// src/core/wechat.ts
var SHARE_SOURCES = { moment: "朋友圈", link: "链接", chat: "聊天记录", square: "广场", calendar: "日程", shop: "商品", book: "小说片段", note: "备忘录", photo: "照片", fav: "收藏", mail: "信件", game: "小游戏", music: "音乐", dating: "约会" };
function cleanShare(sh) {
  if (!sh) return null;
  const title = String(sh.title ?? "").trim().slice(0, 80);
  const desc = String(sh.desc ?? "").trim().slice(0, sh.source === "book" ? 1500 : sh.source === "music" ? 900 : 600);
  const items = Array.isArray(sh.items) ? sh.items.slice(0, 30).map((i) => ({ name: String(i?.name ?? "").slice(0, 40), text: String(i?.text ?? "").slice(0, 300) })) : void 0;
  if (!title && !desc && !items?.length) return null;
  return {
    source: String(sh.source ?? "link").slice(0, 20),
    title: title || (items?.length ? "聊天记录" : desc.slice(0, 20)),
    desc,
    ...sh.author ? { author: String(sh.author).slice(0, 40) } : {},
    ...sh.ref ? { ref: String(sh.ref).slice(0, 60) } : {},
    ...items?.length ? { items } : {}
  };
}
function shareLabel(sh) {
  const src = SHARE_SOURCES[sh.source] ?? sh.source;
  if (sh.items?.length) return `[分享·${src}「${sh.title}」：${sh.items.map((i) => `${i.name}：${i.text}`).join(" / ")}]`;
  return `[分享·${src}${sh.author ? `（${sh.author}）` : ""}「${sh.title}」${sh.desc ? `：${sh.desc}` : ""}]`;
}
function voiceSeconds(text) {
  return Math.max(1, Math.min(60, Math.round(Array.from(text).length / 4)));
}
function matchSticker(meaning, lib) {
  const m = meaning.trim();
  if (!m) return void 0;
  return lib.find((s) => s.meaning === m) ?? lib.find((s) => s.meaning.includes(m) || m.includes(s.meaning));
}
function richFromProposal(c, stickers = []) {
  if (!c) return null;
  const pick = (v) => String(v ?? "").trim();
  const image = pick(c.image);
  if (image) return { kind: "image", text: image.slice(0, 300) };
  const voice = pick(c.voice);
  if (voice) return { kind: "voice", text: voice.slice(0, MAX_TEXT), duration: voiceSeconds(voice) };
  const loc = pick(c.location);
  if (loc) return { kind: "location", text: loc.slice(0, 80) };
  const sh = cleanShare(c.share ? { ...c.share, source: "link" } : void 0);
  if (sh) return { kind: "share", text: sh.title, share: sh };
  const st = pick(c.sticker);
  if (st) {
    const hit = matchSticker(st, stickers);
    return { kind: "sticker", text: (hit?.meaning ?? st).slice(0, 40), ...hit ? { sticker: hit.id } : {} };
  }
  const text = pick(c.text);
  return text ? { kind: "text", text } : null;
}
function richPayload(r) {
  return {
    text: r.text,
    ...r.kind !== "text" ? { kind: r.kind } : {},
    ...r.duration ? { duration: r.duration } : {},
    ...r.sticker ? { sticker: r.sticker } : {},
    ...r.share ? { share: r.share } : {}
  };
}
function richLabel(payload, forModel = true) {
  const t = String(payload.text ?? "");
  switch (payload.kind) {
    case "image":
      return forModel ? `[图片：${t}]` : "[图片]";
    case "voice":
      return forModel ? `[语音 ${Number(payload.duration ?? voiceSeconds(t))}″：${t}]` : `[语音] ${Number(payload.duration ?? voiceSeconds(t))}″`;
    case "location":
      return `[位置：${t}]`;
    case "sticker":
      return forModel ? `[表情：${t}]` : "[表情]";
    case "share": {
      const sh = payload.share;
      return sh ? forModel ? shareLabel(sh) : `[${SHARE_SOURCES[sh.source] ?? "分享"}] ${sh.title}` : t;
    }
    default:
      return t;
  }
}
function recalledMap(a, chat) {
  const out = /* @__PURE__ */ new Map();
  for (const e of a.events) if (e.type === "msg.recall" && isEventEffective(a, e, chat)) out.set(String(e.payload.target), e);
  return out;
}
function recallable(a, chat, target, actor) {
  if (!target || target.type !== "dm.send" && target.type !== "group.send") return "只能撤回文字、图片等消息";
  if (target.actor !== actor) return "只能撤回自己发的消息";
  if (!isEventEffective(a, target, chat)) return "这条消息已经失效";
  if (recalledMap(a, chat).has(target.id)) return "已经撤回过了";
  return null;
}
function userRecall(a, ctx2, opId, eventId) {
  if (a.ops[opId]) return { ok: true, eventId: a.ops[opId], duplicate: true };
  const target = a.events.find((e2) => e2.id === eventId);
  const bad = recallable(a, ctx2.chat, target, "user");
  if (bad) return { ok: false, reason: bad };
  const e = pushEvent(a, ctx2, { type: "msg.recall", origin: "user", actor: "user", payload: { target: eventId }, opId });
  return { ok: true, eventId: e.id, duplicate: false };
}
function userPat(a, ctx2, opId, where, target) {
  if (a.ops[opId]) return { ok: true, eventId: a.ops[opId], duplicate: true };
  if (where.group) {
    const g = groupStates(a, ctx2.chat).get(where.group);
    if (!g || !g.userIn) return { ok: false, reason: "你不在这个群里" };
    if (target !== "user" && !g.members.includes(target)) return { ok: false, reason: "对方不在群里" };
  } else {
    const pid = where.dm ?? "";
    const c = a.contacts[pid];
    if (!c || c.blocked) return { ok: false, reason: "对方不是可聊天的联系人" };
    if (target !== "user" && target !== pid) return { ok: false, reason: "只能拍自己或对方" };
  }
  const e = pushEvent(a, ctx2, { type: "pat", origin: "user", actor: "user", payload: { target, ...where.group ? { group: where.group } : { to: where.dm } }, opId });
  const conv = where.group ? ensureGroupConv(a, where.group) : ensureDmConv(a, where.dm);
  conv.hidden = false;
  conv.readSeq = e.seq;
  return { ok: true, eventId: e.id, duplicate: false };
}
var MAX_PACKET_COUNT = 50;
function splitPacket(total, count, mode, rand = Math.random) {
  if (count <= 1) return [total];
  if (mode === "normal") {
    const base2 = Math.floor(total / count);
    const out2 = Array.from({ length: count }, () => base2);
    out2[0] += total - base2 * count;
    return out2;
  }
  const out = [];
  let left = total;
  for (let i = count; i > 1; i--) {
    const max = Math.floor(left / i * 2) - 1;
    const v = Math.max(1, Math.min(left - (i - 1), Math.floor(rand() * max) + 1));
    out.push(v);
    left -= v;
  }
  out.push(left);
  return out;
}
function redPacketStates(a, chat) {
  const out = /* @__PURE__ */ new Map();
  for (const e of a.events) {
    if (e.type !== "redpacket.send" && e.type !== "redpacket.grab" || !isEventEffective(a, e, chat)) continue;
    const id = String(e.payload.packet);
    if (e.type === "redpacket.send") {
      out.set(id, {
        id,
        eventId: e.id,
        from: e.actor,
        ...e.payload.to ? { to: String(e.payload.to) } : {},
        ...e.payload.group ? { group: String(e.payload.group) } : {},
        total: Number(e.payload.amount),
        count: Number(e.payload.count ?? 1),
        mode: e.payload.mode === "lucky" ? "lucky" : "normal",
        note: String(e.payload.note ?? ""),
        shares: (e.payload.shares ?? [Number(e.payload.amount)]).map(Number),
        grabs: [],
        seq: e.seq
      });
      continue;
    }
    const p = out.get(id);
    if (!p || p.grabs.length >= p.shares.length || p.grabs.some((g) => g.actor === e.actor)) continue;
    p.grabs.push({ actor: e.actor, amount: p.shares[p.grabs.length], seq: e.seq, eventId: e.id });
  }
  return out;
}
function grabBlocker(a, chat, p, actor) {
  if (!p) return "红包不存在";
  if (p.grabs.some((g) => g.actor === actor)) return "已经领过了";
  if (p.grabs.length >= p.shares.length) return "红包已被领完";
  if (p.to) {
    if (p.to !== actor) return "这个红包不是发给你的";
  } else if (p.group) {
    const g = groupStates(a, chat).get(p.group);
    if (!g) return "群聊不存在";
    if (actor === "user" ? !g.userIn : !g.members.includes(actor)) return "不在这个群里";
  }
  return null;
}
function userSendRedPacket(a, ctx2, opId, where, amountText, count, mode, note) {
  if (a.ops[opId]) return { ok: true, eventId: a.ops[opId], duplicate: true };
  const cents = parseAmount(amountText);
  if (cents === null) return { ok: false, reason: "金额要大于 0，最多两位小数" };
  const n = where.group ? Math.floor(count) : 1;
  if (!(n >= 1 && n <= MAX_PACKET_COUNT)) return { ok: false, reason: `红包个数要在 1–${MAX_PACKET_COUNT} 之间` };
  if (cents < n) return { ok: false, reason: "每个红包至少 0.01" };
  if (cents > 2e4 * n && !where.group) return { ok: false, reason: "单个红包最多 200.00" };
  if (where.group) {
    const g = groupStates(a, ctx2.chat).get(where.group);
    if (!g || !g.userIn) return { ok: false, reason: "你不在这个群里" };
  } else {
    const c = a.contacts[where.dm ?? ""];
    if (!c || c.blocked) return { ok: false, reason: "对方不是可聊天的联系人" };
  }
  const w = walletState(a, ctx2.chat);
  if (!w.initialized) return { ok: false, reason: "先在钱包里设置初始余额" };
  if (cents > w.available) return { ok: false, reason: `余额不足，可用 ${formatMoney(w.available, w.currency)}` };
  const shares = splitPacket(cents, n, where.group ? mode : "normal");
  const e = pushEvent(a, ctx2, {
    type: "redpacket.send",
    origin: "user",
    actor: "user",
    payload: { packet: newId("rp"), ...where.group ? { group: where.group } : { to: where.dm }, amount: cents, count: n, mode: where.group ? mode : "normal", note: note.trim().slice(0, 30) || "恭喜发财，大吉大利", shares },
    opId
  });
  const conv = where.group ? ensureGroupConv(a, where.group) : ensureDmConv(a, where.dm);
  conv.hidden = false;
  conv.readSeq = e.seq;
  return { ok: true, eventId: e.id, duplicate: false };
}
function userGrabRedPacket(a, ctx2, opId, packetId) {
  if (a.ops[opId]) return { ok: true, eventId: a.ops[opId], duplicate: true };
  const p = redPacketStates(a, ctx2.chat).get(packetId);
  const bad = grabBlocker(a, ctx2.chat, p, "user");
  if (bad) return { ok: false, reason: bad };
  const e = pushEvent(a, ctx2, { type: "redpacket.grab", origin: "user", actor: "user", payload: { packet: packetId }, opId });
  return { ok: true, eventId: e.id, duplicate: false };
}
function applyWechat(a, p, ctx2, counters, resolvePerson, resolveGroup) {
  const type = String(p.type ?? "");
  const origin = p.origin === "extracted" ? "extracted" : "npc_initiative";
  const npc = () => {
    if (p.actor === "user") return { outcome: "rejected", reason: "模型不能替玩家操作" };
    const pid = resolvePerson(p.actor);
    if (pid === "failed") return { outcome: "rejected", reason: "依赖的提议未通过" };
    if (!pid) return { outcome: "rejected", reason: "人物不存在" };
    return pid;
  };
  switch (type) {
    case "msg.recall": {
      const pid = npc();
      if (typeof pid !== "string") return pid;
      const target = a.events.find((e2) => e2.id === p.refers);
      const bad = recallable(a, ctx2.chat, target, pid);
      if (bad) return { outcome: "rejected", reason: bad };
      const e = pushEvent(a, ctx2, { type: "msg.recall", origin, actor: pid, payload: { target: target.id } });
      return { outcome: "committed", eventId: e.id };
    }
    case "pat": {
      const pid = npc();
      if (typeof pid !== "string") return pid;
      if (counters.interactions >= ctx2.limits.maxInteractions) return { outcome: "rejected", reason: "超过本轮互动上限" };
      const gid = resolveGroup(p.group);
      const target = p.target === "user" || !p.target ? "user" : resolvePerson(p.target);
      if (!target || target === "failed") return { outcome: "rejected", reason: "拍的对象不存在" };
      if (gid) {
        const g = groupStates(a, ctx2.chat).get(gid);
        if (!g || !g.userIn || !g.members.includes(pid)) return { outcome: "rejected", reason: "不在这个群里" };
      } else {
        const c = a.contacts[pid];
        if (!c || c.blocked) return { outcome: "rejected", reason: "不是可聊天的联系人" };
      }
      counters.interactions += 1;
      const e = pushEvent(a, ctx2, { type: "pat", origin, actor: pid, payload: { target, ...gid ? { group: gid } : { to: "user" } } });
      (gid ? ensureGroupConv(a, gid) : ensureDmConv(a, pid)).hidden = false;
      return { outcome: "committed", eventId: e.id };
    }
    case "redpacket.send": {
      const pid = npc();
      if (typeof pid !== "string") return pid;
      if (!String(p.basis ?? "").trim()) return { outcome: "rejected", reason: "发红包需要写明合理原因" };
      const cents = parseAmount(p.amount ?? "");
      if (cents === null) return { outcome: "rejected", reason: "金额缺失或格式不对" };
      if (cents > ctx2.limits.maxNpcTransfer) return { outcome: "rejected", reason: "超过人物单笔上限" };
      if (counters.messages() >= ctx2.limits.maxMessages) return { outcome: "rejected", reason: "超过本轮消息上限" };
      const gid = resolveGroup(p.group);
      let count = 1;
      if (gid) {
        const g = groupStates(a, ctx2.chat).get(gid);
        if (!g || !g.userIn || !g.members.includes(pid)) return { outcome: "rejected", reason: "不在这个群里" };
        count = Math.max(1, Math.min(MAX_PACKET_COUNT, Math.floor(Number(p.count ?? g.members.length + 1)) || 1));
      } else {
        const c = a.contacts[pid];
        if (!c || c.blocked) return { outcome: "rejected", reason: "不是可聊天的联系人" };
      }
      if (cents < count) return { outcome: "rejected", reason: "金额太小" };
      const mode = gid && p.mode === "lucky" ? "lucky" : "normal";
      const e = pushEvent(a, ctx2, {
        type: "redpacket.send",
        origin,
        actor: pid,
        payload: { packet: newId("rp"), ...gid ? { group: gid } : { to: "user" }, amount: cents, count, mode, note: String(p.note ?? "").slice(0, 30) || "恭喜发财，大吉大利", shares: splitPacket(cents, count, mode) }
      });
      (gid ? ensureGroupConv(a, gid) : ensureDmConv(a, pid)).hidden = false;
      counters.addMessage();
      return { outcome: "committed", eventId: e.id };
    }
    case "redpacket.grab": {
      const pid = npc();
      if (typeof pid !== "string") return pid;
      const packet = redPacketStates(a, ctx2.chat).get(String(p.packet));
      const bad = grabBlocker(a, ctx2.chat, packet, pid);
      if (bad) return { outcome: bad === "已经领过了" ? "noop" : "rejected", reason: bad };
      const e = pushEvent(a, ctx2, { type: "redpacket.grab", origin, actor: pid, payload: { packet: packet.id } });
      return { outcome: "committed", eventId: e.id };
    }
    default:
      return null;
  }
}

// src/core/social.ts
function groupConvId(groupId) {
  return `grp_${groupId}`;
}
function effective(a, chat, types) {
  return a.events.filter((e) => types.includes(e.type) && isEventEffective(a, e, chat));
}
function groupStates(a, chat) {
  const out = /* @__PURE__ */ new Map();
  for (const e of effective(a, chat, ["group.create", "group.invite", "group.leave", "group.kick", "group.rename"])) {
    const gid = String(e.payload.group);
    if (e.type === "group.create") {
      const owner = e.actor === "user" ? "user" : typeof e.payload.owner === "string" ? e.payload.owner : null;
      out.set(gid, { id: gid, name: String(e.payload.name ?? "群聊"), members: [...e.payload.members ?? []], userIn: true, createdSeq: e.seq, owner });
      continue;
    }
    const g = out.get(gid);
    if (!g) continue;
    if (e.type === "group.invite") {
      for (const m of e.payload.members ?? []) if (m === "user") g.userIn = true;
      else if (!g.members.includes(m)) g.members.push(m);
    } else if (e.type === "group.leave") {
      if (e.actor === "user") g.userIn = false;
      else g.members = g.members.filter((m) => m !== e.actor);
    } else if (e.type === "group.kick") {
      const out_ = e.payload.members ?? [];
      if (out_.includes("user")) g.userIn = false;
      g.members = g.members.filter((m) => !out_.includes(m));
    } else if (e.type === "group.rename") {
      g.name = String(e.payload.name ?? g.name);
    }
  }
  for (const g of out.values()) g.members = g.members.filter((m) => a.people[m]);
  return out;
}
function friendRequests(a, chat) {
  const out = /* @__PURE__ */ new Map();
  for (const e of effective(a, chat, ["contact.request", "contact.respond"])) {
    if (e.type === "contact.request") {
      out.set(e.id, { eventId: e.id, from: e.actor, to: String(e.payload.to), greeting: String(e.payload.greeting ?? ""), status: "pending", seq: e.seq });
      continue;
    }
    const r = out.get(String(e.payload.request));
    if (r && r.status === "pending") r.status = e.payload.action === "accept" ? "accepted" : "declined";
  }
  return [...out.values()].sort((x, y) => y.seq - x.seq);
}
function transferStates(a, chat) {
  const out = /* @__PURE__ */ new Map();
  for (const e of effective(a, chat, ["transfer.send", "transfer.accept", "transfer.return"])) {
    const id = String(e.payload.transfer);
    if (e.type === "transfer.send") {
      out.set(id, { id, eventId: e.id, from: e.actor, to: String(e.payload.to), amount: Number(e.payload.amount), note: String(e.payload.note ?? ""), status: "pending", seq: e.seq });
      continue;
    }
    const t = out.get(id);
    if (!t || t.status !== "pending") continue;
    t.status = e.type === "transfer.accept" ? "accepted" : "returned";
  }
  return out;
}
function walletState(a, chat) {
  const w = { initialized: false, currency: "¥", balance: 0, frozen: 0, available: 0, ledger: [] };
  for (const e of effective(a, chat, ["wallet.init", "wallet.adjust"])) {
    if (e.type === "wallet.init") {
      if (w.initialized) continue;
      w.initialized = true;
      w.currency = String(e.payload.currency ?? "¥");
      w.balance += Number(e.payload.amount);
      w.ledger.push({ seq: e.seq, label: "初始余额", delta: Number(e.payload.amount), status: "done" });
    } else {
      w.balance += Number(e.payload.amount);
      w.ledger.push({ seq: e.seq, label: `修正：${String(e.payload.note ?? "")}`, delta: Number(e.payload.amount), status: "done" });
    }
  }
  for (const t of transferStates(a, chat).values()) {
    const name = (pid) => a.people[pid]?.name ?? "对方";
    if (t.from === "user") {
      if (t.status === "pending") {
        w.frozen += t.amount;
        w.ledger.push({ seq: t.seq, label: `转账给 ${name(t.to)}（待领取）`, delta: -t.amount, status: "frozen" });
      } else if (t.status === "accepted") {
        w.balance -= t.amount;
        w.ledger.push({ seq: t.seq, label: `转账给 ${name(t.to)}`, delta: -t.amount, status: "done" });
      }
    } else if (t.to === "user" && t.status === "accepted") {
      w.balance += t.amount;
      w.ledger.push({ seq: t.seq, label: `收到 ${name(t.from)} 的转账`, delta: t.amount, status: "done" });
    }
  }
  for (const p of redPacketStates(a, chat).values()) {
    const name = (pid) => a.people[pid]?.name ?? "对方";
    if (p.from === "user") {
      const taken = p.grabs.filter((g) => g.actor !== "user").reduce((n, g) => n + g.amount, 0);
      const mineBack = p.grabs.filter((g) => g.actor === "user").reduce((n, g) => n + g.amount, 0);
      const left = p.total - taken - mineBack;
      const where = p.to ? `给 ${name(p.to)}` : "群红包";
      if (taken) {
        w.balance -= taken;
        w.ledger.push({ seq: p.seq, label: `发红包（${where}，已领 ${p.grabs.length}/${p.count}）`, delta: -taken, status: "done" });
      }
      if (left) {
        w.frozen += left;
        w.ledger.push({ seq: p.seq, label: `发红包（${where}，未领完）`, delta: -left, status: "frozen" });
      }
    } else {
      const g = p.grabs.find((x) => x.actor === "user");
      if (g) {
        w.balance += g.amount;
        w.ledger.push({ seq: g.seq, label: `领取 ${name(p.from)} 的红包`, delta: g.amount, status: "done" });
      }
    }
  }
  for (const e of effective(a, chat, ["shop.order", "shop.refund"])) {
    if (e.type === "shop.order") {
      const total = Number(e.payload.total) || 0;
      const lines = e.payload.lines ?? [];
      const to = String(e.payload.to ?? "user");
      w.balance -= total;
      w.ledger.push({ seq: e.seq, label: `购物：${lines.map((l) => l.name).join("、").slice(0, 24)}${to !== "user" ? `（送给 ${a.people[to]?.name ?? "对方"}）` : ""}`, delta: -total, status: "done" });
    } else {
      const amount = Number(e.payload.amount) || 0;
      w.balance += amount;
      w.ledger.push({ seq: e.seq, label: "购物退款", delta: amount, status: "done" });
    }
  }
  w.available = w.balance - w.frozen;
  w.ledger.sort((x, y) => y.seq - x.seq);
  return w;
}
function formatMoney(cents, currency = "¥") {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  return `${sign}${currency}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}
function parseAmount(input) {
  const s = String(input).trim();
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(s)) return null;
  const [i, f = ""] = s.split(".");
  const cents = Number(i) * 100 + Number(f.padEnd(2, "0"));
  return cents > 0 ? cents : null;
}
function momentStates(a, chat) {
  const posts = /* @__PURE__ */ new Map();
  for (const e of effective(a, chat, ["moment.post", "moment.like", "moment.unlike", "moment.comment"])) {
    if (e.type === "moment.post") {
      posts.set(e.id, {
        id: e.id,
        actor: e.actor,
        text: String(e.payload.text ?? ""),
        ...e.payload.image ? { image: String(e.payload.image) } : {},
        visibility: e.payload.visibility === "private" ? "private" : "all",
        seq: e.seq,
        likes: [],
        comments: []
      });
      continue;
    }
    const m = posts.get(String(e.payload.post));
    if (!m) continue;
    if (e.type === "moment.like" && !m.likes.includes(e.actor)) m.likes.push(e.actor);
    else if (e.type === "moment.unlike") m.likes = m.likes.filter((x) => x !== e.actor);
    else if (e.type === "moment.comment" && !a.deletedEvents.includes(e.id))
      m.comments.push({ eventId: e.id, actor: e.actor, text: String(e.payload.text ?? ""), ...e.payload.replyTo ? { replyTo: String(e.payload.replyTo) } : {}, seq: e.seq });
  }
  return [...posts.values()].filter((m) => !a.deletedEvents.includes(m.id)).sort((x, y) => y.seq - x.seq);
}
function visibleMoments(a, chat) {
  return momentStates(a, chat).filter((m) => m.actor === "user" || !!a.contacts[m.actor] && !a.contacts[m.actor].blocked && m.visibility === "all");
}
function ensureGroupConv(a, groupId) {
  const id = groupConvId(groupId);
  let c = a.convs[id];
  if (!c) {
    c = { id, app: "messages", kind: "group", personId: groupId, readSeq: a.seq, clearedSeq: 0, hidden: false };
    a.convs[id] = c;
  }
  return c;
}
function applySocial(a, p, ctx2, counters, resolvePerson, refGroups, ref) {
  const type = String(p.type ?? "");
  const origin = p.origin === "extracted" ? "extracted" : "npc_initiative";
  const resolveGroup = (key) => {
    if (!key) return void 0;
    if (key.startsWith("$")) return refGroups.get(key.slice(1));
    return key;
  };
  const visibleContact = (pid) => !!a.contacts[pid] && !a.contacts[pid].blocked;
  switch (type) {
    case "group.create": {
      if (origin !== "extracted") return { outcome: "rejected", reason: "建群必须来自正文中明确发生的事件" };
      const name = String(p.name ?? "").trim().slice(0, MAX_NAME) || "群聊";
      const members = [];
      for (const m of p.members ?? []) {
        const pid = resolvePerson(m);
        if (pid === "failed") return { outcome: "rejected", reason: "依赖的提议未通过" };
        if (pid && !members.includes(pid)) members.push(pid);
      }
      if (!members.length) return { outcome: "rejected", reason: "群里没有可识别的成员" };
      const gid = newId("g");
      const ev = pushEvent(a, ctx2, { type: "group.create", origin, actor: "system", payload: { group: gid, name, members } });
      ensureGroupConv(a, gid);
      refGroups.set(ref, gid);
      return { outcome: "committed", eventId: ev.id };
    }
    case "group.send": {
      const gid = resolveGroup(p.group);
      const g = gid ? groupStates(a, ctx2.chat).get(gid) : void 0;
      if (!g) return { outcome: "rejected", reason: "群聊不存在" };
      if (!g.userIn) return { outcome: "rejected", reason: "{{user}} 已不在这个群里，收不到新消息" };
      const rich = richFromProposal(p.content, ctx2.stickers);
      const text = rich?.text ?? "";
      if (!rich || !text) return { outcome: "needs_info", reason: p.missing || "缺少消息内容" };
      if (text.length > MAX_TEXT) return { outcome: "rejected", reason: `消息超过 ${MAX_TEXT} 字` };
      if (counters.messages() >= ctx2.limits.maxMessages) return { outcome: "rejected", reason: "超过本轮消息上限" };
      let actor;
      if (p.actor === "user") {
        if (origin !== "extracted") return { outcome: "rejected", reason: "模型不能替玩家主动发消息" };
        const input = normalizeForQuote(ctx2.userInput ?? "");
        if (!input || !input.includes(normalizeForQuote(text))) {
          const ev2 = pushEvent(a, ctx2, { type: "group.send", origin, actor: "user", payload: { group: gid, text }, status: "needs_info", reason: "玩家输入中没有这段原文，请确认要发送的内容" });
          return { outcome: "needs_info", eventId: ev2.id, reason: ev2.reason ?? "" };
        }
        actor = "user";
      } else {
        const pid = resolvePerson(p.actor);
        if (pid === "failed") return { outcome: "rejected", reason: "依赖的提议未通过" };
        if (!pid || !g.members.includes(pid)) return { outcome: "rejected", reason: "发送者不是群成员" };
        actor = pid;
      }
      const replyTo = p.replyTo && a.events.some((e) => e.id === p.replyTo && e.type === "group.send" && e.payload.group === gid) ? p.replyTo : void 0;
      const ev = pushEvent(a, ctx2, { type: "group.send", origin: actor === "user" ? "extracted" : origin, actor, payload: { group: gid, ...richPayload(rich), ...replyTo ? { replyTo } : {} } });
      const conv = ensureGroupConv(a, gid);
      conv.hidden = false;
      if (actor === "user") conv.readSeq = ev.seq;
      counters.addMessage();
      return { outcome: "committed", eventId: ev.id };
    }
    case "group.leave": {
      const gid = resolveGroup(p.group);
      const g = gid ? groupStates(a, ctx2.chat).get(gid) : void 0;
      const pid = resolvePerson(p.actor);
      if (!g || !pid || pid === "failed" || !g.members.includes(pid)) return { outcome: "rejected", reason: "不是这个群的成员" };
      if (!String(p.basis ?? "").trim()) return { outcome: "rejected", reason: "退群需要合理原因" };
      const ev = pushEvent(a, ctx2, { type: "group.leave", origin, actor: pid, payload: { group: gid } });
      return { outcome: "committed", eventId: ev.id };
    }
    case "contact.request": {
      const pid = resolvePerson(p.actor);
      if (!pid || pid === "failed") return { outcome: "rejected", reason: "人物不存在" };
      if (a.contacts[pid]) return { outcome: "noop", reason: "已经是联系人" };
      if (friendRequests(a, ctx2.chat).some((r) => r.status === "pending" && (r.from === pid || r.to === pid))) return { outcome: "noop", reason: "已有待处理的申请" };
      const ev = pushEvent(a, ctx2, { type: "contact.request", origin, actor: pid, payload: { to: "user", greeting: String(p.content?.text ?? "").slice(0, 60) } });
      return { outcome: "committed", eventId: ev.id };
    }
    case "contact.respond": {
      const pid = resolvePerson(p.actor);
      if (!pid || pid === "failed") return { outcome: "rejected", reason: "人物不存在" };
      const req = friendRequests(a, ctx2.chat).find((r) => r.status === "pending" && r.from === "user" && r.to === pid);
      if (!req) return { outcome: "rejected", reason: "没有发给这个人的待处理申请" };
      const ev = pushEvent(a, ctx2, { type: "contact.respond", origin, actor: pid, payload: { request: req.eventId, action: p.action === "accept" ? "accept" : "decline" } });
      if (p.action === "accept") a.contacts[pid] = { personId: pid, app: "messages", blocked: false, pinned: false, muted: false, addedSeq: ev.seq, eventId: ev.id };
      return { outcome: "committed", eventId: ev.id };
    }
    case "moment.post": {
      if (p.actor === "user") return { outcome: "rejected", reason: "朋友圈只能由玩家自己发" };
      const pid = resolvePerson(p.actor);
      if (pid === "failed") return { outcome: "rejected", reason: "依赖的提议未通过" };
      if (!pid || !visibleContact(pid)) return { outcome: "rejected", reason: "不是可见的联系人" };
      if (counters.posts >= ctx2.limits.maxPosts) return { outcome: "rejected", reason: "超过本轮动态上限" };
      const text = String(p.content?.text ?? "").trim().slice(0, MAX_TEXT);
      const image = String(p.content?.image ?? "").trim().slice(0, 300);
      if (!text && !image) return { outcome: "rejected", reason: "动态内容为空" };
      counters.posts += 1;
      const ev = pushEvent(a, ctx2, { type: "moment.post", origin, actor: pid, payload: { text, ...image ? { image } : {}, visibility: "all" } });
      return { outcome: "committed", eventId: ev.id };
    }
    case "moment.like":
    case "moment.comment": {
      if (p.actor === "user") return { outcome: "rejected", reason: "模型不能替玩家点赞或评论" };
      const pid = resolvePerson(p.actor);
      if (pid === "failed") return { outcome: "rejected", reason: "依赖的提议未通过" };
      if (!pid || !visibleContact(pid)) return { outcome: "rejected", reason: "不是可见的联系人" };
      const post = momentStates(a, ctx2.chat).find((m) => m.id === p.post);
      if (!post) return { outcome: "rejected", reason: "动态不存在" };
      if (post.visibility === "private" || post.actor !== "user" && !visibleContact(post.actor)) return { outcome: "rejected", reason: "对方看不到这条动态" };
      if (counters.interactions >= ctx2.limits.maxInteractions) return { outcome: "rejected", reason: "超过本轮互动上限" };
      if (type === "moment.like") {
        if (post.likes.includes(pid)) return { outcome: "noop", reason: "已经点过赞" };
        counters.interactions += 1;
        const ev2 = pushEvent(a, ctx2, { type: "moment.like", origin, actor: pid, payload: { post: post.id } });
        return { outcome: "committed", eventId: ev2.id };
      }
      const text = String(p.content?.text ?? "").trim().slice(0, 500);
      if (!text) return { outcome: "rejected", reason: "评论为空" };
      const replyTo = p.replyTo && post.comments.some((c) => c.eventId === p.replyTo) ? p.replyTo : void 0;
      counters.interactions += 1;
      const ev = pushEvent(a, ctx2, { type: "moment.comment", origin, actor: pid, payload: { post: post.id, text, ...replyTo ? { replyTo } : {} } });
      return { outcome: "committed", eventId: ev.id };
    }
    case "transfer.send": {
      const cents = parseAmount(p.amount ?? "");
      if (cents === null) return { outcome: "needs_info", reason: "金额缺失或格式不对" };
      if (p.actor === "user") {
        if (origin !== "extracted") return { outcome: "rejected", reason: "模型不能替玩家付款" };
        const pid2 = resolvePerson(p.to);
        if (pid2 === "failed" || !pid2) return { outcome: "needs_info", reason: "不清楚转给谁" };
        const ev2 = pushEvent(a, ctx2, {
          type: "transfer.send",
          origin,
          actor: "user",
          payload: { transfer: newId("tf"), to: pid2, amount: cents, note: String(p.note ?? "").slice(0, 40) },
          status: "needs_info",
          reason: "正文里提到要转账，请在手机里确认"
        });
        return { outcome: "needs_info", eventId: ev2.id, reason: ev2.reason ?? "" };
      }
      const pid = resolvePerson(p.actor);
      if (pid === "failed") return { outcome: "rejected", reason: "依赖的提议未通过" };
      if (!pid || !visibleContact(pid)) return { outcome: "rejected", reason: "不是可见的联系人" };
      if (p.to !== void 0 && p.to !== "user") return { outcome: "rejected", reason: "只支持人物转给玩家" };
      if (!String(p.basis ?? "").trim()) return { outcome: "rejected", reason: "人物转账需要写明合理原因" };
      if (cents > ctx2.limits.maxNpcTransfer) return { outcome: "rejected", reason: `超过人物单笔转账上限 ${formatMoney(ctx2.limits.maxNpcTransfer)}` };
      if (counters.messages() >= ctx2.limits.maxMessages) return { outcome: "rejected", reason: "超过本轮消息上限" };
      const ev = pushEvent(a, ctx2, { type: "transfer.send", origin, actor: pid, payload: { transfer: newId("tf"), to: "user", amount: cents, note: String(p.note ?? "").slice(0, 40) } });
      const conv = ensureDmConv(a, pid);
      conv.hidden = false;
      counters.addMessage();
      return { outcome: "committed", eventId: ev.id };
    }
    case "transfer.respond": {
      const pid = resolvePerson(p.actor);
      if (!pid || pid === "failed") return { outcome: "rejected", reason: "回应者不存在" };
      const t = transferStates(a, ctx2.chat).get(String(p.transfer));
      if (!t || t.to !== pid) return { outcome: "rejected", reason: "找不到转给这个人的转账" };
      if (t.status !== "pending") return { outcome: "noop", reason: "这笔转账已经处理过" };
      const ev = pushEvent(a, ctx2, { type: p.action === "return" ? "transfer.return" : "transfer.accept", origin, actor: pid, payload: { transfer: t.id } });
      return { outcome: "committed", eventId: ev.id };
    }
    default: {
      const r = applyWechat(a, p, ctx2, counters, resolvePerson, resolveGroup);
      return r ?? { outcome: "rejected", reason: `不支持的事件类型「${type}」` };
    }
  }
}
var dup = (a, opId) => a.ops[opId] ? { ok: true, eventId: a.ops[opId], duplicate: true } : null;
var ok = (e) => ({ ok: true, eventId: e.id, duplicate: false });
function userCreateGroup(a, ctx2, opId, name, members) {
  const d = dup(a, opId);
  if (d) return d;
  const valid = members.filter((m) => a.contacts[m] && !a.contacts[m].blocked);
  if (valid.length < 2) return { ok: false, reason: "至少选择两位联系人" };
  const gid = newId("g");
  const title = name.trim().slice(0, MAX_NAME) || valid.map((m) => a.people[m]?.name ?? "").slice(0, 3).join("、");
  const e = pushEvent(a, ctx2, { type: "group.create", origin: "user", actor: "user", payload: { group: gid, name: title, members: valid }, opId });
  ensureGroupConv(a, gid);
  return ok(e);
}
function userGroupSend(a, ctx2, opId, groupId, rawText, kind = "text", opts = {}) {
  const d = dup(a, opId);
  if (d) return d;
  const g = groupStates(a, ctx2.chat).get(groupId);
  if (!g) return { ok: false, reason: "群聊不存在" };
  if (!g.userIn) return { ok: false, reason: "你已退出这个群" };
  const text = rawText.trim();
  if (!text || text.length > MAX_TEXT) return { ok: false, reason: "消息为空或过长" };
  const e = pushEvent(a, ctx2, { type: "group.send", origin: "user", actor: "user", payload: { group: groupId, ...sendPayload(text, kind, opts) }, opId });
  const conv = ensureGroupConv(a, groupId);
  conv.hidden = false;
  conv.readSeq = e.seq;
  return ok(e);
}
function userInviteToGroup(a, ctx2, opId, groupId, members) {
  const d = dup(a, opId);
  if (d) return d;
  const g = groupStates(a, ctx2.chat).get(groupId);
  if (!g || !g.userIn) return { ok: false, reason: "你不在这个群里" };
  const add = members.filter((m) => a.contacts[m] && !g.members.includes(m));
  if (!add.length) return { ok: false, reason: "没有可邀请的新成员" };
  return ok(pushEvent(a, ctx2, { type: "group.invite", origin: "user", actor: "user", payload: { group: groupId, members: add }, opId }));
}
function userLeaveGroup(a, ctx2, opId, groupId) {
  const d = dup(a, opId);
  if (d) return d;
  const g = groupStates(a, ctx2.chat).get(groupId);
  if (!g || !g.userIn) return { ok: false, reason: "你不在这个群里" };
  return ok(pushEvent(a, ctx2, { type: "group.leave", origin: "user", actor: "user", payload: { group: groupId }, opId }));
}
function userPostMoment(a, ctx2, opId, text, image, visibility) {
  const d = dup(a, opId);
  if (d) return d;
  const t = text.trim().slice(0, MAX_TEXT);
  const img = image.trim().slice(0, 300);
  if (!t && !img) return { ok: false, reason: "写点什么再发吧" };
  return ok(pushEvent(a, ctx2, { type: "moment.post", origin: "user", actor: "user", payload: { text: t, ...img ? { image: img } : {}, visibility }, opId }));
}
function userToggleLike(a, ctx2, opId, postId) {
  const d = dup(a, opId);
  if (d) return d;
  const post = momentStates(a, ctx2.chat).find((m) => m.id === postId);
  if (!post) return { ok: false, reason: "动态不存在" };
  const liked = post.likes.includes("user");
  return ok(pushEvent(a, ctx2, { type: liked ? "moment.unlike" : "moment.like", origin: "user", actor: "user", payload: { post: postId }, opId }));
}
function userComment(a, ctx2, opId, postId, text, replyTo) {
  const d = dup(a, opId);
  if (d) return d;
  const post = momentStates(a, ctx2.chat).find((m) => m.id === postId);
  if (!post) return { ok: false, reason: "动态不存在" };
  const t = text.trim().slice(0, 500);
  if (!t) return { ok: false, reason: "评论不能为空" };
  return ok(pushEvent(a, ctx2, { type: "moment.comment", origin: "user", actor: "user", payload: { post: postId, text: t, ...replyTo ? { replyTo } : {} }, opId }));
}
function userInitWallet(a, ctx2, opId, amountText, currency) {
  const d = dup(a, opId);
  if (d) return d;
  if (walletState(a, ctx2.chat).initialized) return { ok: false, reason: "钱包已经设置过初始余额" };
  const cents = amountText.trim() === "0" ? 0 : parseAmount(amountText);
  if (cents === null) return { ok: false, reason: "金额格式不对，最多两位小数" };
  return ok(pushEvent(a, ctx2, { type: "wallet.init", origin: "user", actor: "user", payload: { amount: cents, currency: currency.trim().slice(0, 4) || "¥" }, opId }));
}
function userAdjustWallet(a, ctx2, opId, deltaText, note) {
  const d = dup(a, opId);
  if (d) return d;
  const w = walletState(a, ctx2.chat);
  if (!w.initialized) return { ok: false, reason: "先设置初始余额" };
  const neg = deltaText.trim().startsWith("-");
  const cents = parseAmount(deltaText.trim().replace(/^[+-]/, ""));
  if (cents === null) return { ok: false, reason: "金额格式不对" };
  const delta = neg ? -cents : cents;
  if (w.available + delta < 0) return { ok: false, reason: "修正后可用余额会小于 0" };
  if (!note.trim()) return { ok: false, reason: "请写明修正原因" };
  return ok(pushEvent(a, ctx2, { type: "wallet.adjust", origin: "user", actor: "user", payload: { amount: delta, note: note.trim().slice(0, 40) }, opId }));
}
function userSendTransfer(a, ctx2, opId, personId, amountText, note) {
  const d = dup(a, opId);
  if (d) return d;
  const cents = parseAmount(amountText);
  if (cents === null) return { ok: false, reason: "金额要大于 0，最多两位小数" };
  const contact = a.contacts[personId];
  if (!contact) return { ok: false, reason: "对方还不是联系人" };
  if (contact.blocked) return { ok: false, reason: "你已在本 App 中拉黑对方" };
  const w = walletState(a, ctx2.chat);
  if (!w.initialized) return { ok: false, reason: "先在钱包里设置初始余额" };
  if (cents > w.available) return { ok: false, reason: `余额不足，可用 ${formatMoney(w.available, w.currency)}` };
  const e = pushEvent(a, ctx2, { type: "transfer.send", origin: "user", actor: "user", payload: { transfer: newId("tf"), to: personId, amount: cents, note: note.trim().slice(0, 40) }, opId });
  const conv = ensureDmConv(a, personId);
  conv.hidden = false;
  conv.readSeq = e.seq;
  return ok(e);
}
function userConfirmTransfer(a, ctx2, eventId) {
  const e = a.events.find((x) => x.id === eventId);
  if (!e || e.type !== "transfer.send" || e.status !== "needs_info" || e.actor !== "user") return { ok: false, reason: "这笔转账不需要确认" };
  const pid = String(e.payload.to);
  const contact = a.contacts[pid];
  if (!contact || contact.blocked) return { ok: false, reason: "对方不是可转账的联系人" };
  const w = walletState(a, ctx2.chat);
  if (!w.initialized) return { ok: false, reason: "先在钱包里设置初始余额" };
  if (Number(e.payload.amount) > w.available) return { ok: false, reason: `余额不足，可用 ${formatMoney(w.available, w.currency)}` };
  e.status = "committed";
  delete e.reason;
  ensureDmConv(a, pid).hidden = false;
  return ok(e);
}
function userRespondTransfer(a, ctx2, opId, transferId, action) {
  const d = dup(a, opId);
  if (d) return d;
  const t = transferStates(a, ctx2.chat).get(transferId);
  if (!t || t.to !== "user") return { ok: false, reason: "找不到这笔转账" };
  if (t.status !== "pending") return { ok: false, reason: "这笔转账已经处理过了" };
  return ok(pushEvent(a, ctx2, { type: action === "accept" ? "transfer.accept" : "transfer.return", origin: "user", actor: "user", payload: { transfer: t.id }, opId }));
}
function userKickFromGroup(a, ctx2, opId, groupId, members) {
  const d = dup(a, opId);
  if (d) return d;
  const g = groupStates(a, ctx2.chat).get(groupId);
  if (!g || !g.userIn) return { ok: false, reason: "你不在这个群里" };
  if (g.owner !== "user") return { ok: false, reason: "只有群主可以移出成员" };
  const out = members.filter((m) => g.members.includes(m));
  if (!out.length) return { ok: false, reason: "没有选择要移出的成员" };
  return ok(pushEvent(a, ctx2, { type: "group.kick", origin: "user", actor: "user", payload: { group: groupId, members: out }, opId }));
}
function userRenameGroup(a, ctx2, opId, groupId, name) {
  const d = dup(a, opId);
  if (d) return d;
  const g = groupStates(a, ctx2.chat).get(groupId);
  if (!g || !g.userIn) return { ok: false, reason: "你不在这个群里" };
  const n = name.trim().slice(0, MAX_NAME);
  if (!n || n === g.name) return { ok: false, reason: "群名没有变化" };
  return ok(pushEvent(a, ctx2, { type: "group.rename", origin: "user", actor: "user", payload: { group: groupId, name: n }, opId }));
}
function userSendFriendRequest(a, ctx2, opId, personId, greeting) {
  const d = dup(a, opId);
  if (d) return d;
  if (!a.people[personId]) return { ok: false, reason: "人物不存在" };
  if (a.contacts[personId]) return { ok: false, reason: "已经是联系人" };
  if (a.people[personId].status) return { ok: false, reason: "这个人已经联系不上了" };
  if (friendRequests(a, ctx2.chat).some((r) => r.status === "pending" && (r.to === personId || r.from === personId))) return { ok: false, reason: "已经有一条待处理的申请" };
  return ok(pushEvent(a, ctx2, { type: "contact.request", origin: "user", actor: "user", payload: { to: personId, greeting: greeting.trim().slice(0, 60) }, opId }));
}
function userRespondFriendRequest(a, ctx2, opId, requestId, accept) {
  const d = dup(a, opId);
  if (d) return d;
  const req = friendRequests(a, ctx2.chat).find((r) => r.eventId === requestId);
  if (!req || req.to !== "user") return { ok: false, reason: "找不到这条申请" };
  if (req.status !== "pending") return { ok: false, reason: "这条申请已经处理过" };
  const e = pushEvent(a, ctx2, { type: "contact.respond", origin: "user", actor: "user", payload: { request: requestId, action: accept ? "accept" : "decline" }, opId });
  if (accept) a.contacts[req.from] = { personId: req.from, app: "messages", blocked: false, pinned: false, muted: false, addedSeq: e.seq, eventId: e.id };
  return ok(e);
}

// src/core/clock.ts
var WEEKDAYS = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];
var DATE_RE = /^(\d{1,4})-(\d{1,2})-(\d{1,2})$/;
var TIME_RE = /^(\d{1,2}):(\d{2})$/;
function toMinutes(date, time = "00:00") {
  const d = DATE_RE.exec(date.trim());
  const t = TIME_RE.exec(time.trim());
  if (!d || !t) return null;
  const [y, m, day] = [Number(d[1]), Number(d[2]), Number(d[3])];
  const [hh, mm] = [Number(t[1]), Number(t[2])];
  if (m < 1 || m > 12 || day < 1 || day > 31 || hh > 23 || mm > 59) return null;
  const ms = Date.UTC(y, m - 1, day, hh, mm);
  const check = new Date(ms);
  if (check.getUTCDate() !== day) return null;
  return Math.round(ms / 6e4);
}
function parts(minutes) {
  const dt = new Date(minutes * 6e4);
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate(), hh: dt.getUTCHours(), mm: dt.getUTCMinutes(), wd: dt.getUTCDay() };
}
var pad = (n) => String(n).padStart(2, "0");
var dateStr = (p) => `${p.y}-${pad(p.m)}-${pad(p.d)}`;
var timeStr = (p) => `${pad(p.hh)}:${pad(p.mm)}`;
var dayIndex = (minutes) => Math.floor(minutes / 1440);
function realMinutes(now2 = /* @__PURE__ */ new Date()) {
  return Math.round(Date.UTC(now2.getFullYear(), now2.getMonth(), now2.getDate(), now2.getHours(), now2.getMinutes()) / 6e4);
}
function chatTimeLabel(t, now2) {
  const p = parts(t);
  const diff = dayIndex(now2) - dayIndex(t);
  const hm2 = timeStr(p);
  if (diff === 0) return hm2;
  if (diff === 1) return `昨天 ${hm2}`;
  if (diff > 1 && diff < 7) return `${WEEKDAYS[p.wd]} ${hm2}`;
  const n = parts(now2);
  return p.y === n.y ? `${p.m}月${p.d}日 ${hm2}` : `${p.y}年${p.m}月${p.d}日 ${hm2}`;
}
var TICKS = /* @__PURE__ */ new Set(["dm.send", "group.send", "transfer.send", "transfer.accept", "transfer.return", "redpacket.send", "redpacket.grab", "pat", "moment.post", "moment.comment", "contact.request", "contact.respond"]);
function hash(s) {
  let n = 0;
  for (const ch of s) n = n * 31 + ch.charCodeAt(0) >>> 0;
  return n;
}
function timeline(a, chat, real = realMinutes()) {
  const at = /* @__PURE__ */ new Map();
  let cur2 = null;
  let meta = { source: "real" };
  for (const e of a.events) {
    if (!isEventEffective(a, e, chat)) continue;
    if (e.type === "clock.set") {
      const m = Number(e.payload.minutes);
      if (!Number.isFinite(m)) continue;
      cur2 = m;
      meta = {
        source: e.payload.source ?? "story",
        ...e.payload.label ? { label: String(e.payload.label) } : {},
        ...e.payload.place ? { place: String(e.payload.place) } : meta.place ? { place: meta.place } : {},
        ...e.payload.weather ? { weather: String(e.payload.weather) } : {}
      };
      at.set(e.id, cur2);
      continue;
    }
    if (cur2 === null) {
      at.set(e.id, realMinutes(new Date(e.createdAt)));
      continue;
    }
    if (TICKS.has(e.type)) cur2 += e.actor === "user" ? 1 : 1 + hash(e.id) % 3;
    else if (e.type === "call.log" && !e.payload.summary) cur2 += Math.max(1, Math.round((Number(e.payload.secs) || 0) / 60));
    at.set(e.id, cur2);
  }
  return { at, now: cur2 === null ? { minutes: real, source: "real" } : { minutes: cur2, ...meta } };
}
function storyNow(a, chat) {
  return timeline(a, chat).now;
}
var CN = { 零: 0, "〇": 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
function cnNum(s) {
  if (/^\d+$/.test(s)) return Number(s);
  if (!s || [...s].some((c) => !(c in CN))) return null;
  if (s.length === 1) return CN[s];
  if (s[0] === "十") return 10 + (CN[s[1]] ?? 0);
  if (s[1] === "十") return CN[s[0]] * 10 + (s[2] ? CN[s[2]] : 0);
  return null;
}
function parseStoryTime(raw, prev) {
  const s = raw.replace(/\s+/g, " ").trim();
  if (!s) return null;
  const base2 = prev !== null ? parts(prev) : null;
  let y;
  let mo;
  let d;
  let hh;
  let mm = 0;
  let m;
  if (m = /(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?/.exec(s)) [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  else if (m = /(\d{1,2}|[一二三四五六七八九十]{1,3})月(\d{1,2}|[一二三四五六七八九十]{1,3})[日号]/.exec(s)) {
    mo = cnNum(m[1]) ?? void 0;
    d = cnNum(m[2]) ?? void 0;
  }
  if (m = /(\d{1,2}):(\d{2})/.exec(s)) [hh, mm] = [Number(m[1]), Number(m[2])];
  else if (m = /(\d{1,2}|[零〇一二两三四五六七八九十]{1,3})[点時时](半|(\d{1,2}|[零〇一二三四五六七八九十]{1,3})分?)?/.exec(s)) {
    hh = cnNum(m[1]) ?? void 0;
    if (m[2] === "半") mm = 30;
    else if (m[3]) mm = cnNum(m[3]) ?? 0;
  }
  if (hh !== void 0) {
    const pm = /下午|傍晚|晚上|夜里|夜晚|今晚|晚间/.test(s);
    const late = /深夜|半夜|凌晨/.test(s);
    if (pm && hh < 12) hh += 12;
    if (late && hh === 12) hh = 0;
    if (/中午/.test(s) && hh < 6) hh += 12;
    if (/\b(PM|P\.M\.)\b/i.test(s) && hh < 12) hh += 12;
    else if (/\b(AM|A\.M\.)\b/i.test(s) && hh === 12) hh = 0;
  }
  const hasDate = mo !== void 0 && d !== void 0;
  if (!hasDate && hh === void 0) return null;
  const year = y ?? base2?.y ?? (/* @__PURE__ */ new Date()).getFullYear();
  const month = mo ?? base2?.m ?? (/* @__PURE__ */ new Date()).getMonth() + 1;
  const day = d ?? base2?.d ?? (/* @__PURE__ */ new Date()).getDate();
  const hour = hh ?? (hasDate ? base2?.hh ?? 8 : 8);
  const minute = hh === void 0 ? base2?.mm ?? 0 : mm;
  let out = toMinutes(`${year}-${month}-${day}`, `${hour}:${pad(minute)}`);
  if (out === null) return null;
  if (!hasDate && prev !== null && out < prev) out += 1440;
  return out;
}
function clockPayload(c) {
  return {
    minutes: c.minutes,
    source: c.source,
    ...c.label?.trim() ? { label: c.label.trim().slice(0, 40) } : {},
    ...c.place?.trim() ? { place: c.place.trim().slice(0, 30) } : {},
    ...c.weather?.trim() ? { weather: c.weather.trim().slice(0, 20) } : {}
  };
}
function same(a, chat, c) {
  const now2 = storyNow(a, chat);
  if (now2.source === "real") return false;
  return Math.abs(now2.minutes - c.minutes) <= 2 && (!c.place || c.place === now2.place) && (!c.weather || c.weather === now2.weather) && (!c.label || c.label === now2.label);
}
function setClock(a, ctx2, c) {
  if (same(a, ctx2.chat, c)) return null;
  return pushEvent(a, ctx2, { type: "clock.set", origin: "system", actor: "system", payload: clockPayload(c) });
}
function userSetClock(a, ctx2, opId, c) {
  if (a.ops[opId]) return { ok: true, eventId: a.ops[opId], duplicate: true };
  const e = pushEvent(a, { ...ctx2, source: { ...ctx2.source, anchor: null } }, { type: "clock.set", origin: "user", actor: "user", payload: clockPayload({ ...c, source: "user" }), opId });
  return { ok: true, eventId: e.id, duplicate: false };
}
function applyClock(a, p, ctx2, done) {
  if (done.clock) return { outcome: "rejected", reason: "一批里只能设置一次时间" };
  const prev = storyNow(a, ctx2.chat);
  const prevMin = prev.source === "real" ? null : prev.minutes;
  const text = [p.date ?? "", p.time ?? ""].join(" ").trim();
  let minutes = prevMin;
  if (text) {
    const pd = p.date && DATE_RE.test(p.date) ? p.date : null;
    minutes = pd ? toMinutes(pd, p.time && TIME_RE.test(p.time) ? p.time : prevMin !== null ? timeStr(parts(prevMin)) : "08:00") : parseStoryTime(text, prevMin);
  }
  if (minutes === null) return { outcome: "rejected", reason: "看不懂这个时间" };
  done.clock = true;
  const e = setClock(a, ctx2, { minutes, source: "story", ...p.label ? { label: p.label } : {}, ...p.place ? { place: p.place } : {}, ...p.weather ? { weather: p.weather } : {} });
  return e ? { outcome: "committed", eventId: e.id } : { outcome: "noop", reason: "时间没有变化" };
}
function dmReadState(a, chat, personId) {
  let lastMine;
  let read = false;
  for (const e of a.events) {
    if (!isEventEffective(a, e, chat) || e.payload.group) continue;
    if (e.actor === "user" && e.payload.to === personId && ["dm.send", "transfer.send", "redpacket.send"].includes(e.type)) {
      lastMine = e;
      read = false;
    } else if (lastMine && e.actor === personId && ["dm.send", "dm.read", "transfer.send", "transfer.accept", "transfer.return", "redpacket.send", "redpacket.grab", "pat"].includes(e.type)) {
      read = true;
    }
  }
  return { ...lastMine ? { lastMine: lastMine.id } : {}, read };
}

// src/core/calendar.ts
var USER_KINDS = [["activity", "活动"], ["date", "约会"], ["plan", "安排"], ["exam", "考试"], ["work", "工作"], ["reminder", "提醒"], ["anniversary", "纪念日"], ["class", "课程"], ["shift", "班次"]];
var SCHEDULE_KINDS = ["class", "shift"];
var LUNAR_DAYS = ["", "初一", "初二", "初三", "初四", "初五", "初六", "初七", "初八", "初九", "初十", "十一", "十二", "十三", "十四", "十五", "十六", "十七", "十八", "十九", "二十", "廿一", "廿二", "廿三", "廿四", "廿五", "廿六", "廿七", "廿八", "廿九", "三十"];
var fmt;
function lunarOf(minutes) {
  if (fmt === void 0) {
    try {
      fmt = new Intl.DateTimeFormat("zh-CN-u-ca-chinese", { timeZone: "UTC", year: "numeric", month: "long", day: "numeric" });
    } catch {
      fmt = null;
    }
  }
  if (!fmt) return null;
  try {
    const ps = fmt.formatToParts(new Date(minutes * 6e4));
    const month = ps.find((p) => p.type === "month")?.value ?? "";
    const dayNum = Number(ps.find((p) => p.type === "day")?.value ?? 0);
    const names2 = ["正", "二", "三", "四", "五", "六", "七", "八", "九", "十", "冬", "腊"];
    const leap = month.startsWith("闰");
    const core = month.replace("闰", "").replace("月", "");
    const idx = names2.indexOf(core.replace("十一", "冬").replace("十二", "腊"));
    const monthNum = idx >= 0 ? idx + 1 : core === "十一" ? 11 : core === "十二" ? 12 : 0;
    return { month, day: LUNAR_DAYS[dayNum] ?? String(dayNum), monthNum, dayNum, leap, yearName: ps.find((p) => p.type === "yearName")?.value ?? "" };
  } catch {
    return null;
  }
}
var SOLAR = {
  "01-01": "元旦",
  "02-14": "情人节",
  "03-08": "妇女节",
  "03-12": "植树节",
  "04-01": "愚人节",
  "05-01": "劳动节",
  "05-04": "青年节",
  "06-01": "儿童节",
  "09-10": "教师节",
  "10-01": "国庆节",
  "10-31": "万圣夜",
  "11-11": "双十一",
  "12-24": "平安夜",
  "12-25": "圣诞节"
};
var LUNAR_FEST = { "1-1": "春节", "1-15": "元宵节", "2-2": "龙抬头", "5-5": "端午节", "7-7": "七夕", "7-15": "中元节", "8-15": "中秋节", "9-9": "重阳节", "12-8": "腊八节", "12-23": "小年" };
function nthWeekday(y, m, wd, n) {
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  return 1 + (wd - first + 7) % 7 + (n - 1) * 7;
}
function qingming(y) {
  const yy = y % 100;
  const c = y >= 2e3 ? 4.81 : 5.59;
  return Math.floor(yy * 0.2422 + c) - Math.floor((yy - 1) / 4) + (y >= 2e3 && yy === 0 ? 1 : 0);
}
function realFestivals(minutes) {
  const p = parts(minutes);
  const key = `${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
  const out = [];
  if (SOLAR[key]) out.push(SOLAR[key]);
  if (p.m === 5 && p.d === nthWeekday(p.y, 5, 0, 2)) out.push("母亲节");
  if (p.m === 6 && p.d === nthWeekday(p.y, 6, 0, 3)) out.push("父亲节");
  if (p.m === 4 && p.d === qingming(p.y)) out.push("清明节");
  const l = lunarOf(minutes);
  if (l && !l.leap) {
    const f = LUNAR_FEST[`${l.monthNum}-${l.dayNum}`];
    if (f) out.push(f);
    const next = lunarOf(minutes + 1440);
    if (next && next.monthNum === 1 && next.dayNum === 1 && !next.leap) out.push("除夕");
  }
  return out;
}
function calendarItems(a, chat) {
  const items = /* @__PURE__ */ new Map();
  for (const e of a.events) {
    if (e.type !== "calendar.add" && e.type !== "calendar.remove" || !isEventEffective(a, e, chat)) continue;
    const id = String(e.payload.item);
    if (e.type === "calendar.remove") {
      items.delete(id);
      continue;
    }
    items.set(id, {
      id,
      title: String(e.payload.title ?? ""),
      date: String(e.payload.date ?? ""),
      ...e.payload.time ? { time: String(e.payload.time) } : {},
      ...e.payload.end ? { end: String(e.payload.end) } : {},
      ...e.payload.place ? { place: String(e.payload.place) } : {},
      ...e.payload.note ? { note: String(e.payload.note) } : {},
      kind: e.payload.kind ?? "plan",
      yearly: !!e.payload.yearly || e.payload.repeat === "yearly",
      repeat: ["weekly", "monthly", "yearly"].includes(String(e.payload.repeat)) ? e.payload.repeat : e.payload.yearly ? "yearly" : "none",
      ...e.payload.owner ? { owner: String(e.payload.owner) } : {},
      ...Array.isArray(e.payload.people) ? { people: e.payload.people.filter((x) => a.people[x]) } : {},
      from: e.origin === "user" ? e.payload.kind === "festival" ? "world" : "user" : "story"
    });
  }
  return [...items.values()];
}
function itemsOn(a, chat, minutes, opts) {
  const p = parts(minutes);
  const md = `${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
  const full = `${p.y}-${md}`;
  const out = [];
  if (opts.real) for (const f of realFestivals(minutes)) out.push({ id: `real:${f}`, title: f, date: full, kind: "festival", yearly: true, repeat: "yearly", from: "real" });
  for (const person of Object.values(a.people)) {
    if (person.birthday === md && !person.status) out.push({ id: `bd:${person.id}`, title: `${a.contacts[person.id]?.remark || person.name}的生日`, date: md, kind: "birthday", yearly: true, repeat: "yearly", people: [person.id], from: "person" });
  }
  if (a.me?.birthday === md) out.push({ id: "bd:user", title: "我的生日", date: md, kind: "birthday", yearly: true, repeat: "yearly", from: "person" });
  for (const it of calendarItems(a, chat)) {
    const d = it.date.length === 5 ? it.date : it.date.slice(5);
    if (it.repeat === "yearly" || it.yearly) {
      if (d === md) out.push(it);
      continue;
    }
    if (it.repeat === "weekly" || it.repeat === "monthly") {
      const start2 = toMinutes(it.date);
      if (start2 === null || dayIndex(minutes) < dayIndex(start2)) continue;
      const sp = parts(start2);
      if (it.repeat === "weekly" ? sp.wd === p.wd : sp.d === p.d) out.push(it);
      continue;
    }
    if (it.date === full) out.push(it);
  }
  return out;
}
function upcoming(a, chat, now2, days, opts) {
  const out = [];
  const start2 = dayIndex(now2) * 1440;
  for (let i = 0; i <= days; i++) for (const item of itemsOn(a, chat, start2 + i * 1440, opts)) out.push({ minutes: start2 + i * 1440, inDays: i, item });
  return out;
}
var DATE_FULL = /^\d{4}-\d{2}-\d{2}$/;
var DATE_MD = /^\d{2}-\d{2}$/;
var HM = /^\d{1,2}:\d{2}$/;
function cleanItem(input) {
  const title = String(input.title ?? "").trim().slice(0, 40);
  if (!title) return "请填写标题";
  const date = String(input.date ?? "").trim();
  const yearly = !!input.yearly || input.repeat === "yearly" || DATE_MD.test(date);
  const repeat = yearly ? "yearly" : input.repeat === "weekly" || input.repeat === "monthly" ? input.repeat : "none";
  if (repeat !== "none" && repeat !== "yearly" && !DATE_FULL.test(date)) return "重复的日程需要完整的开始日期";
  if (!(DATE_FULL.test(date) && toMinutes(date) !== null) && !(yearly && (DATE_MD.test(date) || DATE_FULL.test(date)))) return "日期格式应为 YYYY-MM-DD";
  const kind = ["plan", "anniversary", "festival", "reminder", "activity", "date", "exam", "work", "class", "shift"].includes(String(input.kind)) ? String(input.kind) : "plan";
  if ((kind === "class" || kind === "shift") && (!input.time || !input.end)) return "课程和班次要填开始和结束时间";
  const time = input.time && HM.test(input.time) ? input.time : "";
  const end = time && input.end && HM.test(input.end) ? input.end : "";
  return {
    item: input.item || newId("cal"),
    title,
    date: yearly && DATE_FULL.test(date) ? date.slice(5) : date,
    ...time ? { time } : {},
    ...end ? { end } : {},
    ...input.place?.trim() ? { place: input.place.trim().slice(0, 40) } : {},
    ...repeat === "weekly" || repeat === "monthly" ? { repeat } : {},
    ...input.note?.trim() ? { note: input.note.trim().slice(0, 120) } : {},
    kind,
    ...yearly ? { yearly: true } : {},
    ...input.people?.length ? { people: input.people.slice(0, 8) } : {},
    ...input.owner ? { owner: String(input.owner).slice(0, 40) } : {}
  };
}
function userAddCalendar(a, ctx2, opId, input) {
  if (a.ops[opId]) return { ok: true, eventId: a.ops[opId], duplicate: true };
  if (input.item && !calendarItems(a, ctx2.chat).some((i) => i.id === input.item)) return { ok: false, reason: "日程不存在" };
  const payload = cleanItem(input);
  if (typeof payload === "string") return { ok: false, reason: payload };
  const e = pushEvent(a, { ...ctx2, source: { ...ctx2.source, anchor: null } }, { type: "calendar.add", origin: "user", actor: "user", payload, opId });
  return { ok: true, eventId: e.id, duplicate: false };
}
function userRemoveCalendar(a, ctx2, opId, itemId) {
  if (a.ops[opId]) return { ok: true, eventId: a.ops[opId], duplicate: true };
  if (!calendarItems(a, ctx2.chat).some((i) => i.id === itemId)) return { ok: false, reason: "日程不存在" };
  const e = pushEvent(a, { ...ctx2, source: { ...ctx2.source, anchor: null } }, { type: "calendar.remove", origin: "user", actor: "user", payload: { item: itemId }, opId });
  return { ok: true, eventId: e.id, duplicate: false };
}
function applyCalendar(a, p, ctx2, resolvePerson) {
  const people = (p.members ?? []).map(resolvePerson).filter((x) => !!x && x !== "failed");
  const payload = cleanItem({ title: p.title ?? p.name ?? "", date: p.date ?? "", ...p.time ? { time: p.time } : {}, ...p.place ? { place: p.place } : {}, ...p.note ? { note: p.note } : {}, kind: "plan", people });
  if (typeof payload === "string") return { outcome: "rejected", reason: payload };
  const dup4 = calendarItems(a, ctx2.chat).find((i) => i.title === payload.title && i.date === payload.date);
  if (dup4) return { outcome: "noop", reason: "已经记在日历上了" };
  const e = pushEvent(a, ctx2, { type: "calendar.add", origin: p.origin === "extracted" ? "extracted" : "npc_initiative", actor: "system", payload });
  return { outcome: "committed", eventId: e.id };
}
var hm = (t) => {
  const [a, b] = t.split(":").map(Number);
  return (a ?? 0) * 60 + (b ?? 0);
};
function scheduleOn(a, chat, owner, minutes) {
  return itemsOn(a, chat, minutes, { real: false }).filter((i) => SCHEDULE_KINDS.includes(i.kind) && (i.owner ?? "user") === owner && i.time && i.end).sort((x, y) => hm(x.time) - hm(y.time));
}
function busyNow(a, chat, owner, now2) {
  const day = Math.floor(now2 / 1440) * 1440;
  const t = now2 - day;
  const list = scheduleOn(a, chat, owner, now2);
  return {
    ...list.find((i) => hm(i.time) <= t && t < hm(i.end)) ? { now: list.find((i) => hm(i.time) <= t && t < hm(i.end)) } : {},
    ...list.find((i) => hm(i.time) > t) ? { next: list.find((i) => hm(i.time) > t) } : {}
  };
}
function busyLine(a, chat, owner, now2) {
  const b = busyNow(a, chat, owner, now2);
  const label = (i) => `${i.kind === "shift" ? "上班" : "上课"}「${i.title}」${i.place ? `@${i.place}` : ""}`;
  if (b.now) return `此刻在${label(b.now)}，到 ${b.now.end} 结束`;
  if (b.next) return `今天接下来 ${b.next.time} ${label(b.next)}`;
  return "";
}

// src/core/square.ts
var LANGS = { zh: "中文", en: "English", ja: "日本語", ko: "한국어", fr: "Français", de: "Deutsch", es: "Español", ru: "Русский", pt: "Português", it: "Italiano", th: "ไทย", vi: "Tiếng Việt", ar: "العربية" };
var num = (v, d = 0) => Number.isFinite(Number(v)) ? Math.max(0, Math.round(Number(v))) : d;
function tagsOf(text) {
  return [...new Set([...text.matchAll(/#([^\s#＃,，。.!！?？]{1,24})#?/g)].map((m) => m[1]))].slice(0, 6);
}
function squareState(a, chat) {
  const st = { accounts: /* @__PURE__ */ new Map(), posts: /* @__PURE__ */ new Map(), feed: [], following: /* @__PURE__ */ new Set(), followers: /* @__PURE__ */ new Set(), dms: /* @__PURE__ */ new Map(), trends: [], notices: [] };
  const mine = /* @__PURE__ */ new Set();
  for (const e of a.events) {
    if (!e.type.startsWith("sq.") || !isEventEffective(a, e, chat)) continue;
    const p = e.payload;
    switch (e.type) {
      case "sq.account":
        st.accounts.set(String(p.account), {
          id: String(p.account),
          handle: String(p.handle ?? ""),
          name: String(p.name ?? ""),
          bio: String(p.bio ?? ""),
          lang: String(p.lang ?? "zh"),
          region: String(p.region ?? ""),
          baseFollowers: num(p.followers),
          baseFollowing: num(p.following, 100),
          verified: !!p.verified,
          ...p.person && a.people[String(p.person)] ? { person: String(p.person) } : {},
          open: !!p.open,
          seq: e.seq
        });
        break;
      case "sq.post": {
        if (a.deletedEvents.includes(e.id)) break;
        const post = {
          id: e.id,
          author: e.actor,
          text: String(p.text ?? ""),
          ...p.image ? { image: String(p.image) } : {},
          ...p.trans ? { trans: String(p.trans) } : {},
          lang: String(p.lang ?? "zh"),
          tags: Array.isArray(p.tags) ? p.tags : [],
          ...p.replyTo ? { replyTo: String(p.replyTo) } : {},
          ...p.quote ? { quote: String(p.quote) } : {},
          ago: num(p.ago),
          seq: e.seq,
          baseLikes: num(p.likes),
          baseReposts: num(p.reposts),
          likes: /* @__PURE__ */ new Set(),
          reposts: /* @__PURE__ */ new Set(),
          replies: [],
          quotes: []
        };
        st.posts.set(e.id, post);
        if (e.actor === "user") mine.add(e.id);
        const parent = post.replyTo ? st.posts.get(post.replyTo) : void 0;
        if (parent) {
          parent.replies.push(e.id);
          if (parent.author === "user" && e.actor !== "user") st.notices.push({ kind: "reply", actor: e.actor, post: e.id, seq: e.seq, eventId: e.id });
        } else st.feed.push({ post: e.id, seq: e.seq });
        const q = post.quote ? st.posts.get(post.quote) : void 0;
        if (q) {
          q.quotes.push(e.id);
          if (q.author === "user" && e.actor !== "user") st.notices.push({ kind: "quote", actor: e.actor, post: e.id, seq: e.seq, eventId: e.id });
        }
        break;
      }
      case "sq.like":
      case "sq.unlike":
      case "sq.repost":
      case "sq.unrepost": {
        const post = st.posts.get(String(p.post));
        if (!post) break;
        const set = e.type.includes("like") ? post.likes : post.reposts;
        if (e.type.startsWith("sq.un")) {
          set.delete(e.actor);
          if (e.type === "sq.unrepost") st.feed = st.feed.filter((f) => !(f.post === post.id && f.by === e.actor));
        } else if (!set.has(e.actor)) {
          set.add(e.actor);
          if (e.type === "sq.repost") st.feed.push({ post: post.id, by: e.actor, seq: e.seq });
          if (post.author === "user" && e.actor !== "user") st.notices.push({ kind: e.type === "sq.like" ? "like" : "repost", actor: e.actor, post: post.id, seq: e.seq, eventId: e.id });
        }
        break;
      }
      case "sq.follow":
      case "sq.unfollow": {
        const target = String(p.target);
        if (e.actor === "user") {
          if (e.type === "sq.follow") st.following.add(target);
          else st.following.delete(target);
        } else if (target === "user") {
          if (e.type === "sq.follow") {
            if (!st.followers.has(e.actor)) st.notices.push({ kind: "follow", actor: e.actor, seq: e.seq, eventId: e.id });
            st.followers.add(e.actor);
          } else st.followers.delete(e.actor);
        }
        break;
      }
      case "sq.dm": {
        const other = e.actor === "user" ? String(p.to) : e.actor;
        st.dms.set(other, [...st.dms.get(other) ?? [], e]);
        if (e.actor !== "user") st.notices.push({ kind: "dm", actor: e.actor, seq: e.seq, eventId: e.id });
        break;
      }
      case "sq.trend":
        st.trends = (p.topics ?? []).map((t) => ({ tag: String(t.tag), heat: num(t.heat), desc: String(t.desc ?? ""), story: !!t.story }));
        break;
    }
  }
  st.feed.sort((x, y) => y.seq - x.seq);
  st.notices.sort((x, y) => y.seq - x.seq);
  return st;
}
function hiddenFor(a, p) {
  if (p.author === "user") return false;
  const me = a.sqMe;
  if (!me) return false;
  if (me.muted?.includes(p.author) || me.blocked?.includes(p.author)) return true;
  const words = me.mutedWords ?? [];
  const text = `${p.text}
${p.trans ?? ""}`.toLowerCase();
  return words.some((w) => w && text.includes(w.toLowerCase()));
}
function likeCount(p) {
  return p.baseLikes + p.likes.size;
}
function repostCount(p) {
  return p.baseReposts + p.reposts.size;
}
function followerCount(st, id) {
  const acc = st.accounts.get(id);
  return (acc?.baseFollowers ?? 0) + (st.following.has(id) ? 1 : 0);
}
function sqName(a, st, id) {
  if (id === "user") return a.sqMe?.name || "我";
  return st.accounts.get(id)?.name || "已注销";
}
function sqHandle(a, st, id) {
  if (id === "user") return a.sqMe?.handle || "me";
  return st.accounts.get(id)?.handle || "unknown";
}
function squareRelated(a, st, e) {
  if (!e.type.startsWith("sq.") || e.type === "sq.account" || e.type === "sq.like" || e.type === "sq.unlike") return false;
  if (e.actor === "user") return e.type !== "sq.unfollow" && e.type !== "sq.unrepost";
  if (e.type === "sq.trend") return (e.payload.topics ?? []).some((t) => t.story);
  if (e.type === "sq.dm") return e.payload.to === "user";
  if (e.type === "sq.follow") return e.payload.target === "user";
  if (st.accounts.get(e.actor)?.person) return e.type === "sq.post" || e.type === "sq.repost";
  if (e.type === "sq.post") {
    const parent = st.posts.get(String(e.payload.replyTo ?? e.payload.quote ?? ""));
    return parent?.author === "user";
  }
  if (e.type === "sq.repost") return st.posts.get(String(e.payload.post))?.author === "user";
  return false;
}
function describeSquare(a, st, e, who3) {
  const acct = (id) => {
    if (id === "user") return `{{user}}（广场网名「${a.sqMe?.name || "未设置"}」${a.sqMe?.public ? "" : "，别人不知道是 TA"}）`;
    const acc = st.accounts.get(id);
    if (!acc) return "某个账号";
    return `${acc.name}(@${acc.handle})${acc.person ? `，是 ${who3(acc.person)} 的${acc.open ? "实名" : "小号（别人看不出是 TA）"}账号` : ""}`;
  };
  const text = (p2) => `${String(p2.text ?? "")}${p2.trans ? `（中文：${String(p2.trans)}）` : ""}${p2.image ? ` [图片：${String(p2.image)}]` : ""}`;
  const postBrief = (id) => {
    const p2 = st.posts.get(String(id));
    return p2 ? `${sqName(a, st, p2.author)} 的帖子「${p2.text.slice(0, 40)}」` : "一条帖子";
  };
  const p = e.payload;
  switch (e.type) {
    case "sq.post":
      return p.replyTo ? `广场 ${acct(e.actor)} 回复了${postBrief(p.replyTo)}：${text(p)}` : p.quote ? `广场 ${acct(e.actor)} 引用转发了${postBrief(p.quote)}：${text(p)}` : `广场 ${acct(e.actor)} 发帖：${text(p)}`;
    case "sq.repost":
      return `广场 ${acct(e.actor)} 转发了${postBrief(p.post)}`;
    case "sq.follow":
      return `广场 ${acct(e.actor)} 关注了 ${acct(String(p.target))}`;
    case "sq.dm":
      return `广场私信 ${acct(e.actor)} → ${acct(String(p.to))}：${text(p)}`;
    case "sq.trend":
      return `广场热搜：${(p.topics ?? []).filter((t) => t.story).map((t) => `#${t.tag}#（${t.desc}）`).join("、")}`;
    default:
      return "";
  }
}
var dup2 = (a, opId) => a.ops[opId] ? { ok: true, eventId: a.ops[opId], duplicate: true } : null;
var ok2 = (e) => ({ ok: true, eventId: e.id, duplicate: false });
function userSqPost(a, ctx2, opId, input) {
  const d = dup2(a, opId);
  if (d) return d;
  if (!a.sqMe?.name) return { ok: false, reason: "先设置你的广场账号" };
  const text = input.text.trim().slice(0, 500);
  const image = input.image?.trim().slice(0, 300) ?? "";
  if (!text && !image) return { ok: false, reason: "写点什么再发吧" };
  const st = squareState(a, ctx2.chat);
  if (input.replyTo && !st.posts.has(input.replyTo)) return { ok: false, reason: "原帖不存在" };
  if (input.quote && !st.posts.has(input.quote)) return { ok: false, reason: "原帖不存在" };
  return ok2(pushEvent(a, ctx2, { type: "sq.post", origin: "user", actor: "user", payload: { text, ...image ? { image } : {}, lang: "zh", tags: tagsOf(text), ...input.replyTo ? { replyTo: input.replyTo } : {}, ...input.quote ? { quote: input.quote } : {} }, opId }));
}
function userSqToggle(a, ctx2, opId, kind, postId) {
  const d = dup2(a, opId);
  if (d) return d;
  const post = squareState(a, ctx2.chat).posts.get(postId);
  if (!post) return { ok: false, reason: "帖子不存在" };
  const on = (kind === "like" ? post.likes : post.reposts).has("user");
  if (kind === "repost" && !on && !a.sqMe?.name) return { ok: false, reason: "先设置你的广场账号" };
  return ok2(pushEvent(a, ctx2, { type: `sq.${on ? "un" : ""}${kind}`, origin: "user", actor: "user", payload: { post: postId }, opId }));
}
function userSqFollow(a, ctx2, opId, target, follow) {
  const d = dup2(a, opId);
  if (d) return d;
  const st = squareState(a, ctx2.chat);
  if (!st.accounts.has(target)) return { ok: false, reason: "账号不存在" };
  if (st.following.has(target) === follow) return { ok: false, reason: follow ? "已经关注了" : "没有关注" };
  return ok2(pushEvent(a, ctx2, { type: follow ? "sq.follow" : "sq.unfollow", origin: "user", actor: "user", payload: { target }, opId }));
}
function userSqDm(a, ctx2, opId, to, text) {
  const d = dup2(a, opId);
  if (d) return d;
  if (!a.sqMe?.name) return { ok: false, reason: "先设置你的广场账号" };
  if (!squareState(a, ctx2.chat).accounts.has(to)) return { ok: false, reason: "账号不存在" };
  const t = text.trim().slice(0, 500);
  if (!t) return { ok: false, reason: "消息不能为空" };
  return ok2(pushEvent(a, ctx2, { type: "sq.dm", origin: "user", actor: "user", payload: { to, text: t }, opId }));
}
var CAP = { "sq.account": 10, "sq.post": 20, "sq.repost": 12, "sq.like": 40, "sq.follow": 8, "sq.dm": 3, "sq.trend": 1 };
function applySquare(a, p, ctx2, batch, ref) {
  const type = String(p.type);
  const q = p;
  batch.counts[type] = (batch.counts[type] ?? 0) + 1;
  if (batch.counts[type] > (CAP[type] ?? 10)) return { outcome: "rejected", reason: "超过本轮数量上限" };
  const origin = p.origin === "extracted" ? "extracted" : "npc_initiative";
  const st = squareState(a, ctx2.chat);
  const resolveAcct = (k) => {
    const s = String(k ?? "");
    if (s.startsWith("$")) return batch.refAccounts.get(s.slice(1));
    return st.accounts.has(s) ? s : void 0;
  };
  const resolvePost = (k) => {
    const s = String(k ?? "");
    if (s.startsWith("$")) return batch.refAccounts.get(`post:${s.slice(1)}`);
    return st.posts.has(s) ? s : void 0;
  };
  if (type === "sq.account") {
    const acc = q.account ?? {};
    const handle = String(acc.handle ?? "").replace(/^@/, "").replace(/\s+/g, "_").slice(0, 24);
    const name = String(acc.name ?? "").trim().slice(0, 30);
    if (!handle || !name) return { outcome: "rejected", reason: "账号缺少网名或用户名" };
    if ([...st.accounts.values()].some((x) => x.handle.toLowerCase() === handle.toLowerCase())) {
      const same2 = [...st.accounts.values()].find((x) => x.handle.toLowerCase() === handle.toLowerCase());
      batch.refAccounts.set(ref, same2.id);
      return { outcome: "noop", reason: "账号已存在" };
    }
    const person = acc.person && a.people[String(acc.person)] && !a.people[String(acc.person)].status ? String(acc.person) : void 0;
    if (person && [...st.accounts.values()].some((x) => x.person === person)) return { outcome: "rejected", reason: "这个人已经有账号了" };
    const id = newId("sa");
    const e = pushEvent(a, ctx2, {
      type: "sq.account",
      origin,
      actor: "system",
      payload: {
        account: id,
        handle,
        name,
        bio: String(acc.bio ?? "").slice(0, 120),
        lang: LANGS[String(acc.lang)] ? String(acc.lang) : "zh",
        region: String(acc.region ?? "").slice(0, 20),
        followers: num(acc.followers),
        following: num(acc.following, 100),
        ...acc.verified ? { verified: true } : {},
        ...person ? { person, open: !!acc.open } : {}
      }
    });
    batch.refAccounts.set(ref, id);
    return { outcome: "committed", eventId: e.id };
  }
  if (type === "sq.trend") {
    const topics = (Array.isArray(q.topics) ? q.topics : []).slice(0, 12).map((t) => ({ tag: String(t?.tag ?? "").replace(/^#|#$/g, "").slice(0, 24), heat: num(t?.heat), desc: String(t?.desc ?? "").slice(0, 60), story: !!t?.story })).filter((t) => t.tag);
    if (!topics.length) return { outcome: "rejected", reason: "热搜为空" };
    const e = pushEvent(a, ctx2, { type: "sq.trend", origin, actor: "system", payload: { topics } });
    return { outcome: "committed", eventId: e.id };
  }
  if (p.actor === "user") return { outcome: "rejected", reason: "模型不能替玩家在广场上操作" };
  const actor = resolveAcct(p.actor);
  if (!actor) return { outcome: "rejected", reason: "账号不存在" };
  const owner = st.accounts.get(actor)?.person;
  if (owner && a.people[owner]?.status) return { outcome: "rejected", reason: `${a.people[owner].name} 已经不能用手机了` };
  const me = a.sqMe;
  const touched = type === "sq.post" ? [q.replyTo, q.quote] : type === "sq.like" || type === "sq.repost" ? [p.post] : [];
  const touchesUser = touched.some((k) => k && st.posts.get(resolvePost(k) ?? "")?.author === "user");
  if (me?.blocked?.includes(actor) && (touchesUser || type === "sq.follow" && q.target === "user" || type === "sq.dm")) return { outcome: "rejected", reason: "这个账号已被你屏蔽" };
  if (me?.locked && touchesUser) {
    if (!st.followers.has(actor)) return { outcome: "rejected", reason: "你的帖子受保护，只有关注你的人能看到" };
    if (type === "sq.repost" || type === "sq.post" && q.quote && st.posts.get(resolvePost(q.quote) ?? "")?.author === "user") return { outcome: "rejected", reason: "受保护的帖子不能转发" };
  }
  if (type === "sq.dm" && (me?.dmFrom === "none" || me?.dmFrom === "following" && !st.following.has(actor))) return { outcome: "rejected", reason: "你关闭了这个账号的私信" };
  switch (type) {
    case "sq.post": {
      const text = String(p.content?.text ?? "").trim().slice(0, 500);
      const image = String(p.content?.image ?? "").trim().slice(0, 300);
      if (!text && !image) return { outcome: "rejected", reason: "帖子为空" };
      const replyTo = q.replyTo ? resolvePost(q.replyTo) : void 0;
      const quote = q.quote ? resolvePost(q.quote) : void 0;
      if (q.replyTo && !replyTo) return { outcome: "rejected", reason: "回复的帖子不存在" };
      const lang = LANGS[String(q.lang)] ? String(q.lang) : st.accounts.get(actor)?.lang ?? "zh";
      const trans = String(p.content?.trans ?? "").trim().slice(0, 500);
      const e = pushEvent(a, ctx2, {
        type: "sq.post",
        origin,
        actor,
        payload: {
          text,
          ...image ? { image } : {},
          ...trans && lang !== "zh" ? { trans } : {},
          lang,
          tags: Array.isArray(q.tags) ? q.tags.map((x) => String(x).replace(/^#|#$/g, "").slice(0, 24)).slice(0, 6) : tagsOf(text),
          ...replyTo ? { replyTo } : {},
          ...quote ? { quote } : {},
          ago: Math.min(60 * 24 * 7, num(q.ago)),
          likes: Math.min(5e6, num(q.likes)),
          reposts: Math.min(1e6, num(q.reposts))
        }
      });
      batch.refAccounts.set(`post:${ref}`, e.id);
      return { outcome: "committed", eventId: e.id };
    }
    case "sq.like":
    case "sq.repost": {
      const post = resolvePost(p.post);
      if (!post) return { outcome: "rejected", reason: "帖子不存在" };
      const cur2 = st.posts.get(post);
      if (cur2 && (type === "sq.like" ? cur2.likes : cur2.reposts).has(actor)) return { outcome: "noop" };
      const e = pushEvent(a, ctx2, { type, origin, actor, payload: { post } });
      return { outcome: "committed", eventId: e.id };
    }
    case "sq.follow": {
      const target = q.target === "user" ? "user" : resolveAcct(q.target);
      if (!target) return { outcome: "rejected", reason: "关注对象不存在" };
      if (target === "user" && st.followers.has(actor)) return { outcome: "noop" };
      const e = pushEvent(a, ctx2, { type: "sq.follow", origin, actor, payload: { target } });
      return { outcome: "committed", eventId: e.id };
    }
    case "sq.dm": {
      const text = String(p.content?.text ?? "").trim().slice(0, 500);
      if (!text) return { outcome: "rejected", reason: "私信为空" };
      const lang = st.accounts.get(actor)?.lang ?? "zh";
      const trans = String(p.content?.trans ?? "").trim().slice(0, 500);
      const e = pushEvent(a, ctx2, { type: "sq.dm", origin, actor, payload: { to: "user", text, lang, ...trans && lang !== "zh" ? { trans } : {} } });
      return { outcome: "committed", eventId: e.id };
    }
    default:
      return { outcome: "rejected", reason: `不支持的广场操作「${type}」` };
  }
}

// src/core/shop.ts
var STAGE_LABEL = { paid: "待发货", shipped: "已发货", transit: "运输中", delivering: "派送中", delivered: "已签收" };
var EXPRESS_FEE = 1200;
var num2 = (v, d = 0) => Number.isFinite(Number(v)) ? Number(v) : d;
function stagesFor(at, span) {
  return [
    { stage: "paid", at },
    { stage: "shipped", at: at + Math.round(span * 0.15) },
    { stage: "transit", at: at + Math.round(span * 0.35) },
    { stage: "delivering", at: at + Math.round(span * 0.85) },
    { stage: "delivered", at: at + span }
  ];
}
function spanOf(days, ship) {
  const d = Math.max(0.05, days) * (ship === "express" ? 0.5 : 1);
  return Math.max(60, Math.round(d * 24 * 60));
}
function shopState(a, chat) {
  const tl = timeline(a, chat);
  const now2 = tl.now.minutes;
  const st = { items: /* @__PURE__ */ new Map(), orders: [], received: [], now: now2 };
  const byId = /* @__PURE__ */ new Map();
  for (const e of a.events) {
    if (!e.type.startsWith("shop.") || !isEventEffective(a, e, chat)) continue;
    const p = e.payload;
    if (e.type === "shop.item") {
      st.items.set(String(p.item), {
        id: String(p.item),
        name: String(p.name ?? ""),
        price: num2(p.price),
        ...p.orig ? { orig: num2(p.orig) } : {},
        shop: String(p.shop ?? ""),
        desc: String(p.desc ?? ""),
        image: String(p.image ?? ""),
        category: String(p.category ?? ""),
        tags: p.tags ?? [],
        rating: num2(p.rating, 4.8),
        sold: num2(p.sold),
        options: p.options ?? [],
        days: num2(p.days, 2),
        reviews: p.reviews ?? [],
        ...p.reason ? { reason: String(p.reason) } : {},
        ...p.for ? { for: String(p.for) } : {},
        ...p.query ? { query: String(p.query) } : {},
        ...p.imgq ? { imgq: String(p.imgq) } : {},
        seq: e.seq
      });
    } else if (e.type === "shop.order") {
      const at = tl.at.get(e.id) ?? now2;
      const span = num2(p.span, 2880);
      const steps = stagesFor(at, span);
      const o = {
        id: String(p.order),
        lines: p.lines ?? [],
        ship: p.ship === "express" ? "express" : "standard",
        fee: num2(p.fee),
        total: num2(p.total),
        to: String(p.to ?? "user"),
        ...p.note ? { note: String(p.note) } : {},
        anonymous: !!p.anonymous,
        ...p.address ? { address: String(p.address) } : {},
        at,
        span,
        stage: "paid",
        steps,
        reviews: [],
        seq: e.seq
      };
      byId.set(o.id, o);
      st.orders.push(o);
    } else if (e.type === "shop.gift") {
      const at = tl.at.get(e.id) ?? now2;
      const span = num2(p.span, 1440);
      st.received.push({
        id: String(p.gift),
        from: e.actor,
        name: String(p.name ?? ""),
        desc: String(p.desc ?? ""),
        image: String(p.image ?? ""),
        ...p.note ? { note: String(p.note) } : {},
        anonymous: !!p.anonymous,
        at,
        span,
        stage: "paid",
        steps: stagesFor(at, span),
        seq: e.seq
      });
    } else if (e.type === "shop.refund") {
      const o = byId.get(String(p.order));
      if (o && !o.refunded) o.refunded = { amount: num2(p.amount), reason: String(p.reason ?? ""), at: tl.at.get(e.id) ?? now2 };
    } else if (e.type === "shop.review") {
      const o = byId.get(String(p.order));
      if (o) o.reviews.push({ item: String(p.item), stars: num2(p.stars, 5), text: String(p.text ?? "") });
    }
  }
  for (const o of st.orders) {
    const t = o.refunded ? Math.min(now2, o.refunded.at) : now2;
    o.stage = [...o.steps].reverse().find((s) => s.at <= t)?.stage ?? "paid";
  }
  for (const g of st.received) g.stage = [...g.steps].reverse().find((s) => s.at <= now2)?.stage ?? "paid";
  st.orders.sort((x, y) => y.seq - x.seq);
  st.received.sort((x, y) => y.seq - x.seq);
  return st;
}
function orderLabel(o) {
  return o.lines.map((l) => `${l.name}${l.qty > 1 ? ` ×${l.qty}` : ""}`).join("、");
}
function orderStatus(o) {
  if (o.refunded) return o.stage === "delivered" ? "已退货退款" : "已取消 · 已退款";
  return STAGE_LABEL[o.stage];
}
var dup3 = (a, opId) => a.ops[opId] ? { ok: true, eventId: a.ops[opId], duplicate: true } : null;
function userOrder(a, ctx2, opId, input, available) {
  const d = dup3(a, opId);
  if (d) return d;
  const st = shopState(a, ctx2.chat);
  if (!input.lines.length) return { ok: false, reason: "没有选择商品" };
  if (input.to !== "user" && (!a.people[input.to] || a.people[input.to].status)) return { ok: false, reason: "收件人不存在或联系不上" };
  const lines = [];
  let days = 0;
  for (const l of input.lines) {
    const it = st.items.get(l.item);
    if (!it) return { ok: false, reason: "有商品已经下架了" };
    const qty = Math.max(1, Math.min(99, Math.round(l.qty)));
    lines.push({ item: it.id, name: it.name, price: it.price, qty, ...l.option ? { option: l.option.slice(0, 40) } : {}, ...it.image ? { image: it.image } : {}, shop: it.shop });
    days = Math.max(days, it.days);
  }
  const fee = input.ship === "express" ? EXPRESS_FEE : 0;
  const total = lines.reduce((n, l) => n + l.price * l.qty, 0) + fee;
  if (total > available) return { ok: false, reason: "钱包余额不足" };
  const e = pushEvent(a, ctx2, {
    type: "shop.order",
    origin: "user",
    actor: "user",
    payload: {
      order: newId("od"),
      lines,
      ship: input.ship,
      fee,
      total,
      to: input.to,
      span: spanOf(days, input.ship),
      ...input.note?.trim() ? { note: input.note.trim().slice(0, 100) } : {},
      ...input.anonymous ? { anonymous: true } : {},
      ...input.address?.trim() ? { address: input.address.trim().slice(0, 80) } : {}
    },
    opId
  });
  return { ok: true, eventId: e.id, duplicate: false };
}
function userRefund(a, ctx2, opId, orderId, reason) {
  const d = dup3(a, opId);
  if (d) return d;
  const o = shopState(a, ctx2.chat).orders.find((x) => x.id === orderId);
  if (!o) return { ok: false, reason: "订单不存在" };
  if (o.refunded) return { ok: false, reason: "已经退款了" };
  if (o.to !== "user" && o.stage === "delivered") return { ok: false, reason: "礼物已经送到对方手里了，不能退" };
  const e = pushEvent(a, ctx2, { type: "shop.refund", origin: "user", actor: "user", payload: { order: orderId, amount: o.total, reason: reason.trim().slice(0, 60) || "不想要了" }, opId });
  return { ok: true, eventId: e.id, duplicate: false };
}
function userReview(a, ctx2, opId, orderId, item, stars2, text) {
  const d = dup3(a, opId);
  if (d) return d;
  const o = shopState(a, ctx2.chat).orders.find((x) => x.id === orderId);
  if (!o || o.stage !== "delivered" || o.refunded) return { ok: false, reason: "签收后才能评价" };
  if (o.reviews.some((r) => r.item === item)) return { ok: false, reason: "已经评价过了" };
  const e = pushEvent(a, ctx2, { type: "shop.review", origin: "user", actor: "user", payload: { order: orderId, item, stars: Math.max(1, Math.min(5, Math.round(stars2))), text: text.trim().slice(0, 200) }, opId });
  return { ok: true, eventId: e.id, duplicate: false };
}
function cartOf(a) {
  a.shop ??= { cart: [], notified: [] };
  return a.shop.cart;
}
function cartAdd(a, item, qty, option) {
  const cart = cartOf(a);
  const same2 = cart.find((c) => c.item === item && (c.option ?? "") === (option ?? ""));
  if (same2) same2.qty = Math.min(99, same2.qty + qty);
  else cart.unshift({ id: newId("ct"), item, qty: Math.max(1, Math.min(99, qty)), ...option ? { option } : {}, picked: true });
}
function applyShop(a, p, ctx2, counts, resolvePerson) {
  const type = String(p.type);
  if (type === "shop.gift") return applyGift(a, p, ctx2, counts, resolvePerson);
  if (type !== "shop.item") return { outcome: "rejected", reason: `不支持的商店操作「${type}」` };
  counts[type] = (counts[type] ?? 0) + 1;
  if (counts[type] > 20) return { outcome: "rejected", reason: "超过本轮数量上限" };
  const q = p.item ?? {};
  const name = String(q.name ?? "").trim().slice(0, 60);
  const price = Math.round(num2(q.price) * 100);
  if (!name || !(price > 0) || price > 1e10) return { outcome: "rejected", reason: "商品缺少名称或价格" };
  const orig = Math.round(num2(q.orig) * 100);
  const forP = q.for && a.people[String(q.for)] ? String(q.for) : void 0;
  const e = pushEvent(a, ctx2, {
    type: "shop.item",
    origin: "npc_initiative",
    actor: "system",
    payload: {
      item: newId("it"),
      name,
      price,
      ...orig > price ? { orig } : {},
      shop: String(q.shop ?? "").slice(0, 30),
      desc: String(q.desc ?? "").slice(0, 300),
      image: String(q.image ?? "").slice(0, 160),
      category: String(q.category ?? "").slice(0, 12),
      tags: Array.isArray(q.tags) ? q.tags.slice(0, 5).map((t) => String(t).slice(0, 12)) : [],
      rating: Math.max(1, Math.min(5, Math.round(num2(q.rating, 4.8) * 10) / 10)),
      sold: Math.max(0, Math.round(num2(q.sold))),
      options: Array.isArray(q.options) ? q.options.slice(0, 3).map((o) => ({ name: String(o?.name ?? "").slice(0, 10), values: (Array.isArray(o?.values) ? o.values : []).slice(0, 8).map((v) => String(v).slice(0, 20)) })).filter((o) => o.name && o.values.length) : [],
      days: Math.max(0.05, Math.min(30, num2(q.days, 2))),
      reviews: Array.isArray(q.reviews) ? q.reviews.slice(0, 4).map((r) => ({ name: String(r?.name ?? "匿名买家").slice(0, 20), stars: Math.max(1, Math.min(5, Math.round(num2(r?.stars, 5)))), text: String(r?.text ?? "").slice(0, 160) })) : [],
      ...q.reason ? { reason: String(q.reason).slice(0, 100) } : {},
      ...forP ? { for: forP } : {},
      ...q.query ? { query: String(q.query).slice(0, 30) } : {},
      ...q.imgq ? { imgq: String(q.imgq).replace(/[^\w\s-]/g, " ").trim().slice(0, 60) } : {}
    }
  });
  return { outcome: "committed", eventId: e.id };
}
function describeOrder(a, o, who3, now2) {
  const what = orderLabel(o);
  const status = orderStatus(o);
  if (o.to === "user") return `{{user}} 在网上买了：${what}（${status}）`;
  const left = o.stage === "delivered" ? "" : `，预计 ${Math.max(1, Math.ceil((o.at + o.span - now2) / 60))} 小时后送到`;
  return `{{user}} ${o.anonymous ? "匿名" : ""}给 ${who3(o.to)} 买了礼物：${what}${o.note ? `，附言“${o.note}”` : ""}（${status}${o.refunded ? "" : left}）${o.anonymous ? "。对方不知道是谁送的" : ""}`;
}
function applyGift(a, p, ctx2, counts, resolvePerson) {
  counts["shop.gift"] = (counts["shop.gift"] ?? 0) + 1;
  if (counts["shop.gift"] > 2) return { outcome: "rejected", reason: "一次最多两份礼物" };
  if (p.actor === "user") return { outcome: "rejected", reason: "玩家自己买东西请在商店里下单" };
  const actor = resolvePerson ? resolvePerson(p.actor) : p.actor && a.people[p.actor] ? p.actor : void 0;
  if (!actor || actor === "failed" || !a.people[actor]) return { outcome: "rejected", reason: "送礼的人不存在" };
  if (a.people[actor].status) return { outcome: "rejected", reason: "这个人已经不能用手机了" };
  if (a.contacts[actor]?.blocked) return { outcome: "rejected", reason: "已被拉黑" };
  const q = p.item ?? {};
  const name = String(q.name ?? "").trim().slice(0, 60);
  if (!name) return { outcome: "rejected", reason: "礼物缺少名称" };
  const st = shopState(a, ctx2.chat);
  if (st.received.some((g) => g.from === actor && g.name === name && g.stage !== "delivered")) return { outcome: "noop", reason: "这份礼物已经在路上了" };
  const days = Math.max(0.05, Math.min(30, num2(q.days, 1)));
  const e = pushEvent(a, ctx2, {
    type: "shop.gift",
    origin: p.origin === "extracted" ? "extracted" : "npc_initiative",
    actor,
    payload: {
      gift: newId("gf"),
      to: "user",
      name,
      desc: String(q.desc ?? "").slice(0, 200),
      image: String(q.image ?? "").slice(0, 160),
      ...p.note ? { note: String(p.note).slice(0, 100) } : {},
      ...p.anonymous ? { anonymous: true } : {},
      span: Math.max(30, Math.round(days * 24 * 60))
    }
  });
  return { outcome: "committed", eventId: e.id };
}
function describeGift(g, who3, now2) {
  const status = g.stage === "delivered" ? "已经送到 {{user}} 手里" : `${STAGE_LABEL[g.stage]}，预计 ${Math.max(1, Math.ceil((g.at + g.span - now2) / 60))} 小时后送到`;
  return `${who3(g.from)}${g.anonymous ? "（匿名）" : ""}给 {{user}} 买了：${g.name}${g.note ? `，附言“${g.note}”` : ""}（${status}）${g.anonymous ? "。{{user}} 不知道是谁送的" : ""}`;
}

// src/core/mail.ts
var DISTANCE = {
  near: { label: "同城", minutes: 24 * 60 },
  far: { label: "外地", minutes: 3 * 24 * 60 },
  farther: { label: "很远", minutes: 7 * 24 * 60 }
};
var PAPERS = [
  { id: "plain", label: "素笺" },
  { id: "lined", label: "横格" },
  { id: "grid", label: "稿纸" },
  { id: "floral", label: "花笺" },
  { id: "kraft", label: "牛皮纸" }
];
var MAIL_CATS = { personal: "私人", school: "学校", work: "工作", service: "通知", other: "其他" };
function party(v) {
  const o = v;
  const name = String(o?.name ?? "").trim().slice(0, 40);
  const addr = String(o?.addr ?? "").trim().slice(0, 80);
  return name || addr ? { name: name || addr, addr } : void 0;
}
function catOf(v) {
  return v === "school" || v === "work" || v === "service" || v === "other" ? v : "personal";
}
function mailState(a, chat) {
  const tl = timeline(a, chat);
  const now2 = tl.now.minutes;
  const mails = [];
  for (const e of a.events) {
    if (e.type !== "mail.send" || !isEventEffective(a, e, chat) || a.deletedEvents.includes(e.id)) continue;
    const p = e.payload;
    const at = tl.at.get(e.id) ?? now2;
    const span = p.style === "letter" ? Number(p.span) || 1 : 0;
    mails.push({
      id: String(p.mail),
      eventId: e.id,
      from: e.actor,
      to: String(p.to),
      style: p.style === "letter" ? "letter" : "email",
      subject: String(p.subject ?? ""),
      body: String(p.text ?? ""),
      paper: String(p.paper ?? "plain"),
      at,
      arrive: at + span,
      delivered: at + span <= now2,
      ...p.replyTo ? { replyTo: String(p.replyTo) } : {},
      seq: e.seq,
      ...party(p.ext) ? { ext: party(p.ext) } : {},
      cat: catOf(p.cat),
      ...p.lang && p.translation ? { lang: String(p.lang), translation: String(p.translation) } : {}
    });
  }
  mails.sort((x, y) => y.seq - x.seq);
  return { mails, now: now2 };
}
function userSendMail(a, ctx2, opId, input) {
  if (a.ops[opId]) return { ok: true, eventId: a.ops[opId], duplicate: true };
  const ext = input.to === "ext" ? party(input.ext) : void 0;
  if (input.to === "ext") {
    if (!ext) return { ok: false, reason: "写上收件人的名字或地址" };
    if (input.style === "email" && ext.addr && !/^[^\s@]+@[^\s@]+$/.test(ext.addr)) return { ok: false, reason: "邮箱地址格式不对，例如 name@example.com" };
  } else {
    const p = a.people[input.to];
    if (!p || p.status) return { ok: false, reason: "收信人不存在或联系不上" };
  }
  const body = input.body.trim().slice(0, 5e3);
  if (!body) return { ok: false, reason: "信里还没写内容" };
  const span = input.style === "email" ? 1 : DISTANCE[input.distance ?? "near"].minutes;
  const e = pushEvent(a, ctx2, {
    type: "mail.send",
    origin: "user",
    actor: "user",
    payload: {
      mail: newId("ml"),
      to: input.to,
      style: input.style,
      subject: input.subject.trim().slice(0, 60),
      text: body,
      span,
      ...input.style === "letter" ? { paper: input.paper ?? "plain", distance: input.distance ?? "near" } : {},
      ...input.replyTo ? { replyTo: input.replyTo } : {},
      ...ext ? { ext, cat: input.cat ?? "personal" } : {}
    },
    opId
  });
  return { ok: true, eventId: e.id, duplicate: false };
}
function applyMail(a, p, ctx2, counts, resolvePerson) {
  if (p.actor === "user") return { outcome: "rejected", reason: "玩家的信要在手机里写" };
  const q = p;
  if (p.actor === "ext" || !p.actor && q.from) return applyExtMail(a, p, ctx2, counts);
  counts["mail.send"] = (counts["mail.send"] ?? 0) + 1;
  if (counts["mail.send"] > 2) return { outcome: "rejected", reason: "一次最多两封" };
  const actor = resolvePerson(p.actor);
  if (!actor || actor === "failed" || !a.people[actor]) return { outcome: "rejected", reason: "写信的人不存在" };
  if (a.people[actor].status) return { outcome: "rejected", reason: "这个人已经不能写信了" };
  if (a.contacts[actor]?.blocked) return { outcome: "rejected", reason: "已被拉黑" };
  const body = String(p.content?.text ?? "").trim().slice(0, 5e3);
  if (body.length < 10) return { outcome: "rejected", reason: "信太短了，短话请发消息" };
  const style = q.style === "letter" ? "letter" : "email";
  const days = Number(q.days);
  const span = style === "email" ? 1 : Math.max(60, Math.round((Number.isFinite(days) && days > 0 ? Math.min(30, days) : 2) * 1440));
  const e = pushEvent(a, ctx2, {
    type: "mail.send",
    origin: p.origin === "extracted" ? "extracted" : "npc_initiative",
    actor,
    payload: { mail: newId("ml"), to: "user", style, subject: String(q.subject ?? "").slice(0, 60), text: body, span, ...style === "letter" ? { paper: "plain" } : {}, ...q.replyTo ? { replyTo: String(q.replyTo) } : {} }
  });
  return { outcome: "committed", eventId: e.id };
}
function applyExtMail(a, p, ctx2, counts) {
  counts["mail.ext"] = (counts["mail.ext"] ?? 0) + 1;
  if (counts["mail.ext"] > 3) return { outcome: "rejected", reason: "一次最多三封外部邮件" };
  const q = p;
  const from = party(q.from);
  if (!from) return { outcome: "rejected", reason: "缺少发件人" };
  if (Object.values(a.people).some((x) => x.name === from.name)) return { outcome: "rejected", reason: "这是人物列表里的人，应该用人物 ID 写信" };
  const body = String(p.content?.text ?? "").trim().slice(0, 5e3);
  if (body.length < 10) return { outcome: "rejected", reason: "邮件太短了" };
  const subject = String(q.subject ?? "").trim().slice(0, 60);
  const style = q.style === "letter" ? "letter" : "email";
  const days = Number(q.days);
  const span = style === "email" ? 1 : Math.max(60, Math.round((Number.isFinite(days) && days > 0 ? Math.min(30, days) : 2) * 1440));
  const lang = String(q.lang ?? "").trim().slice(0, 20);
  const translation = String(q.translation ?? "").trim().slice(0, 5e3);
  const e = pushEvent(a, ctx2, {
    type: "mail.send",
    origin: p.origin === "extracted" ? "extracted" : "npc_initiative",
    actor: "ext",
    payload: { mail: newId("ml"), to: "user", style, subject, text: body, span, ext: from, cat: catOf(q.cat), ...lang && translation && !/^zh/i.test(lang) ? { lang, translation } : {}, ...style === "letter" ? { paper: "plain" } : {}, ...q.replyTo ? { replyTo: String(q.replyTo) } : {} }
  });
  return { outcome: "committed", eventId: e.id };
}
function mailPartyName(m, side, who3, me = "{{user}}") {
  const id = side === "from" ? m.from : m.to;
  if (id === "user") return me;
  if (id === "ext") return m.ext?.name ?? "（外部）";
  return who3(id);
}
function describeMail(m, who3, now2) {
  const kind = m.style === "email" ? "邮件" : "信";
  const from = mailPartyName(m, "from", who3) + (m.from === "ext" ? `（${MAIL_CATS[m.cat]}${m.ext?.addr ? ` ${m.ext.addr}` : ""}）` : "");
  const to = mailPartyName(m, "to", who3) + (m.to === "ext" && m.ext?.addr ? `（${m.ext.addr}）` : "");
  if (!m.delivered) return `${from}给${to}寄了一封${kind}${m.subject ? `「${m.subject}」` : ""}，还在路上（约 ${Math.max(1, Math.ceil((m.arrive - now2) / 60))} 小时后送到），${to}还不知道内容`;
  return `${from}给${to}的${kind}${m.subject ? `「${m.subject}」` : ""}已送到：${m.body.replace(/\s*\n\s*/g, " / ").slice(0, 600)}${m.body.length > 600 ? "……" : ""}${m.translation ? `（中文意思：${m.translation.replace(/\s*\n\s*/g, " / ").slice(0, 300)}）` : ""}`;
}

// src/core/types.ts
var ARCHIVE_VERSION = 1;
var PROTOCOL_VERSION = 1;

// src/core/views.ts
function isPlainMessage(m) {
  return ["text", "image", "voice", "location", "sticker", "share"].includes(m.kind) && !m.recalled;
}
function anchorOk(e, chat) {
  const a = e.source.anchor;
  if (!a) return true;
  const m = chat.messages.find((x) => x.mid === a.mid);
  return !!m && (a.swipe === void 0 || a.swipe === m.swipe);
}
function shown(a, e, chat) {
  if (a.deletedEvents.includes(e.id) || a.revokedEvents.includes(e.id)) return false;
  return isEventEffective(a, e, chat) || e.status === "needs_info" && e.actor === "user" && anchorOk(e, chat);
}
function preview(m, cur2 = "¥") {
  if (m.recalled || m.kind === "system") return m.text;
  if (m.kind === "image") return "[图片]";
  if (m.kind === "voice") return `[语音] ${m.duration ?? 1}″`;
  if (m.kind === "location") return `[位置] ${m.text}`;
  if (m.kind === "sticker") return "[表情]";
  if (m.kind === "share") return `[分享] ${m.share?.title ?? m.text}`;
  if (m.kind === "redpacket") return `[红包] ${m.packet?.note ?? m.text}`;
  if (m.kind === "transfer") return `[转账] ${cur2}${((m.transfer?.amount ?? m.amount ?? 0) / 100).toFixed(2)}`;
  return m.text;
}
function convMessages(a, chat, convId) {
  const conv = a.convs[convId];
  if (!conv) return [];
  const key = conv.personId;
  const transfers = conv.kind === "dm" ? transferStates(a, chat) : /* @__PURE__ */ new Map();
  const byId = new Map(a.events.map((e) => [e.id, e]));
  const recalled = recalledMap(a, chat);
  const packets = redPacketStates(a, chat);
  const name = (id) => id === "user" ? "你" : a.people[id]?.name ?? "某人";
  const out = [];
  for (const e of a.events) {
    if (e.seq <= conv.clearedSeq || !shown(a, e, chat)) continue;
    let belongs = false;
    if (e.type === "redpacket.grab") {
      const p = packets.get(String(e.payload.packet));
      if (!p || !p.grabs.some((g) => g.eventId === e.id)) continue;
      const inConv = conv.kind === "dm" ? !p.group && (p.from === key || p.to === key) : p.group === key;
      if (!inConv || e.actor !== "user" && p.from !== "user") continue;
      const text = e.actor === "user" ? p.from === "user" ? "你领取了自己发的红包" : `你领取了${name(p.from)}的红包` : `${name(e.actor)}领取了你的红包`;
      out.push({ eventId: e.id, seq: e.seq, mine: false, actor: e.actor, status: e.status, kind: "system", text });
      continue;
    }
    if (conv.kind === "dm") {
      belongs = ["dm.send", "transfer.send", "redpacket.send", "pat"].includes(e.type) && !e.payload.group && (e.actor === key || e.payload.to === key);
    } else {
      belongs = ["group.send", "group.create", "group.invite", "group.leave", "group.kick", "group.rename", "redpacket.send", "pat"].includes(e.type) && e.payload.group === key;
    }
    if (!belongs) continue;
    const base2 = { eventId: e.id, seq: e.seq, mine: e.actor === "user", actor: e.actor, status: e.status, ...e.reason ? { reason: e.reason } : {} };
    const rc = recalled.get(e.id);
    if (rc) {
      out.push({ ...base2, kind: "system", recalled: true, text: `${e.actor === "user" ? "你" : `“${name(e.actor)}”`}撤回了一条消息`, ...e.actor === "user" && !e.payload.kind ? { recalledText: String(e.payload.text ?? "") } : {} });
      continue;
    }
    if (e.type === "pat") {
      const t = String(e.payload.target);
      const text = `${e.actor === "user" ? "我" : `“${name(e.actor)}”`}拍了拍${t === e.actor ? "自己" : t === "user" ? "我" : `“${name(t)}”`}`;
      out.push({ ...base2, mine: false, kind: "system", text });
      continue;
    }
    if (e.type === "redpacket.send") {
      const p = packets.get(String(e.payload.packet));
      out.push({ ...base2, kind: "redpacket", text: String(e.payload.note ?? ""), amount: Number(e.payload.amount), ...p ? { packet: p } : {} });
      continue;
    }
    if (e.type === "transfer.send") {
      const t = transfers.get(String(e.payload.transfer));
      out.push({ ...base2, kind: "transfer", text: String(e.payload.note ?? ""), amount: Number(e.payload.amount), ...t ? { transfer: t } : {} });
    } else if (e.type !== "group.send" && e.type.startsWith("group.")) {
      const who3 = e.actor === "user" ? "你" : e.actor === "system" ? "" : name(e.actor);
      const members = (e.payload.members ?? []).map(name).join("、");
      const text = e.type === "group.create" ? `${who3 ? `${who3}创建了群聊` : "群聊已建立"}，成员：${members}` : e.type === "group.invite" ? `${who3}邀请 ${members} 加入了群聊` : e.type === "group.kick" ? `${who3}将 ${members} 移出了群聊` : e.type === "group.rename" ? `${who3}将群名改为「${String(e.payload.name ?? "")}」` : `${who3}退出了群聊`;
      out.push({ ...base2, mine: false, kind: "system", text });
    } else {
      const rid = e.payload.replyTo ? String(e.payload.replyTo) : "";
      const r = rid ? byId.get(rid) : void 0;
      const k = String(e.payload.kind ?? "text");
      out.push({
        ...base2,
        kind: ["image", "voice", "location", "sticker", "share"].includes(k) ? k : "text",
        ...k === "share" && e.payload.share ? { share: e.payload.share } : {},
        text: String(e.payload.text ?? ""),
        ...e.payload.duration ? { duration: Number(e.payload.duration) } : {},
        ...e.payload.sticker ? { sticker: String(e.payload.sticker) } : {},
        ...r && !a.deletedEvents.includes(r.id) && !recalled.has(r.id) ? { replyTo: { actor: r.actor, text: richLabel(r.payload, false) } } : {}
      });
    }
  }
  return out;
}
function convList(a, chat) {
  const groups = groupStates(a, chat);
  const out = [];
  for (const conv of Object.values(a.convs)) {
    if (conv.hidden) continue;
    let summary;
    if (conv.kind === "group") {
      const g = groups.get(conv.personId);
      if (!g) continue;
      summary = { conv, key: g.id, title: g.name, group: g, pinned: false };
    } else {
      const person = a.people[conv.personId];
      if (!person) continue;
      summary = { conv, key: person.id, title: displayName(a, person.id), person, pinned: a.contacts[person.id]?.pinned ?? false };
    }
    const msgs = convMessages(a, chat, conv.id);
    const unread = msgs.filter((m) => !m.mine && m.kind !== "system" && m.status === "committed" && m.seq > conv.readSeq).length;
    const last = [...msgs].reverse().find((m) => m.kind !== "system" || m.recalled) ?? msgs.at(-1);
    out.push({ ...summary, ...last ? { last: { ...last, text: preview(last) } } : {}, unread });
  }
  return out.sort((x, y) => Number(y.pinned) - Number(x.pinned) || (y.last?.seq ?? y.conv.readSeq) - (x.last?.seq ?? x.conv.readSeq));
}
function totalUnread(a, chat) {
  return convList(a, chat).reduce((n, c) => n + (c.person && a.contacts[c.person.id]?.muted ? 0 : c.unread), 0);
}
function displayName(a, personId) {
  if (personId === "user") return a.me?.nickname || "我";
  const p = a.people[personId];
  if (!p) return "未知";
  return a.contacts[personId]?.remark || p.name;
}

// src/core/style.ts
var SHARED_RULES = `共用规则（所有 App 都要遵守，优先于其他要求）：
A. 人设一致：每个人物的言行都要符合下方资料里的人设、说话风格和{{user}}给 TA 记下的注意事项，前后一致；不同的人说话方式要明显不同，不要都套同一种性格模板。
B. 关系分寸：情绪强度和亲密程度要和两人现在的关系相符。没有剧情依据时，不要吃醋、占有欲、命令、冷暴力、阴阳怪气，也不要突然热情、表白或撒娇。
C. 知识边界、不剧透：人物只知道自己经历过的、{{user}}告诉过 TA 的、公开能看到的事。设定里写了但剧情还没揭晓的秘密、身份、过去，不能在手机上提前说出来或暗示；{{user}}手机里的东西默认只有当事人知道：和别人的私聊只有那两个人知道，群聊只有群成员知道；{{user}}自己的备忘录、收藏、购物和账单、日历、听的歌、相册、匿名小号、约会软件、没寄到的信，别人都不知道。除非{{user}}分享给了 TA、在剧情里当面说过或让 TA 看到过。小说、歌曲只针对分享出来的部分回应，不剧透后面。
D. 像真人：手机上的话通常简短自然；不写小说旁白，不写 *动作* 或（动作）描写，不要每句都加语气词和表情。
E. 不套路：不要反复用同一句口头禅、同一种开场、同一种反应；不要为了“有内容”硬凑互动，没有合适的就少写或不写。`;
function personNotes(p) {
  return p.donts?.length ? `｜{{user}} 记下的注意事项：${p.donts.join("；")}` : "";
}
var ACTION = /(^|[\s。，！？!?])\*[^*\n]{1,40}\*|[（(](?:笑|叹气|摸|揉|轻声|低声|看着|抱|撇嘴|挑眉|歪头|点头|摇头|脸红|沉默)[^）)\n]{0,20}[）)]/;
var EMOJI = /\p{Extended_Pictographic}/gu;
function grams(s) {
  const t = s.replace(/[\s\p{P}\p{S}]/gu, "");
  const out = /* @__PURE__ */ new Set();
  for (let i = 0; i < t.length - 1; i++) out.add(t.slice(i, i + 2));
  return out;
}
function similarity(a, b) {
  const x = grams(a);
  const y = grams(b);
  if (x.size < 3 || y.size < 3) return a.trim() === b.trim() && a.trim().length > 4 ? 1 : 0;
  let n = 0;
  for (const g of x) if (y.has(g)) n++;
  return n / (x.size + y.size - n);
}
function recentTexts(a, chat, actor, limit = 30) {
  const out = [];
  for (let i = a.events.length - 1; i >= 0 && out.length < limit; i--) {
    const e = a.events[i];
    if (e.actor !== actor || !isEventEffective(a, e, chat)) continue;
    const t = e.payload.text;
    if (typeof t === "string" && t.trim()) out.push(t);
  }
  return out;
}
function styleProblem(text, recent, kind = "chat") {
  const t = text.trim();
  if (!t) return null;
  if (ACTION.test(t)) return "有动作描写（手机消息不写 *动作*）";
  const max = kind === "chat" ? 160 : kind === "post" ? 500 : 3e3;
  if (t.length > max) return `太长了（${t.length} 字）`;
  const emoji = t.match(EMOJI)?.length ?? 0;
  if (kind !== "letter" && emoji > 3 && emoji / Math.max(1, t.length) > 0.12) return "表情太多";
  if (t.length >= 6 && recent.some((r) => similarity(r, t) >= 0.8)) return "和这个人最近说过的话几乎一样（重复）";
  return null;
}

// src/core/dating.ts
var LOOKING = ["随便聊聊", "交朋友", "找搭子", "认真恋爱", "还没想好"];
var PROMPT_QS = ["周末通常在做什么", "最近单曲循环的歌", "一个没什么用的技能", "理想的第一次见面", "最受不了的事", "我会因为什么心动", "最近在追的东西", "如果有一天空闲"];
function datingOf(a) {
  return a.dating ??= { profiles: [], matches: [], known: false };
}
function swipe(d, id, kind, rnd = Math.random()) {
  const p = d.profiles.find((x) => x.id === id);
  if (!p || p.swiped) return false;
  p.swiped = kind;
  if (kind === "pass") return false;
  const match = p.likedMe || rnd < Math.min(0.95, p.interest + (kind === "super" ? 0.25 : 0));
  if (match && !d.matches.some((m) => m.id === id)) d.matches.unshift({ id, msgs: [], read: 0, at: Date.now() });
  return match;
}
function cleanProfiles(a, list, now2 = Date.now()) {
  const d = datingOf(a);
  const arr = Array.isArray(list) ? list : Array.isArray(list?.profiles) ? list.profiles : [];
  const out = [];
  const names2 = new Set(d.profiles.map((p) => p.nick));
  const realNames = new Set(Object.values(a.people).flatMap((p) => [p.name, ...p.aliases]));
  for (const x of arr.slice(0, 10)) {
    const nick = String(x?.nick ?? "").trim().slice(0, 20);
    const age = Math.round(Number(x?.age));
    if (!nick || names2.has(nick) || !(age >= 18 && age <= 80)) continue;
    if (realNames.has(nick)) continue;
    const person = typeof x.person === "string" && d.known && a.people[x.person] && !a.people[x.person].status ? x.person : void 0;
    names2.add(nick);
    out.push({
      id: `dt_${now2.toString(36)}${Math.random().toString(36).slice(2, 7)}`,
      nick,
      gender: x.gender === "male" || x.gender === "female" ? x.gender : "other",
      age,
      dist: Math.max(0.3, Math.min(80, Number(x.dist) || 3)),
      bio: String(x.bio ?? "").slice(0, 200),
      tags: (Array.isArray(x.tags) ? x.tags : []).map(String).filter(Boolean).slice(0, 6).map((t) => t.slice(0, 10)),
      prompts: (Array.isArray(x.prompts) ? x.prompts : []).slice(0, 3).map((p) => ({ q: String(p?.q ?? "").slice(0, 30), a: String(p?.a ?? "").slice(0, 120) })).filter((p) => p.q && p.a),
      look: String(x.look ?? "").slice(0, 120),
      interest: Math.max(0.05, Math.min(0.95, Number(x.interest) || 0.4)),
      ...x.likedMe === true ? { likedMe: true } : {},
      ...person ? { person } : {},
      voice: String(x.voice ?? "").slice(0, 80),
      at: now2
    });
  }
  return out;
}
var RULES = `你在“小手机”的约会 App（类似 Tinder，匿名）里工作。只输出一个 JSON 对象，不要其他文字。

${SHARED_RULES}

约会 App 的规则：
- 这是一个匿名平台：大家用网名，不写真名、学校、公司、住址。{{user}} 也是匿名的，没人知道 TA 是谁。
- 所有人都是成年人（18 岁以上）。不写露骨内容，不写骚扰、强迫、PUA；对方可以冷淡、慢热、不回、取消配对，这些都是正常的。
- 资料要像真人随手写的：有人写得认真，有人只写一句，有人用梗，有人很无聊；不同的人用不同的语气，不要都套“温柔 / 有趣 / 爱旅行”的模板，也不要每个人都完美。
- 资料符合剧情的世界观、时代、城市和{{user}}的筛选。`;
function buildProfilesPrompt(a, chat, names2, lore) {
  const d = datingOf(a);
  const me = d.me;
  const seen = d.profiles.slice(-30).map((p) => `${p.nick}（${p.age}）`).join("、") || "（无）";
  const known = d.known ? `
【熟人也可能在用】下面这些人如果按人设、年龄和处境确实可能在用约会软件，可以让其中最多一个用匿名资料出现（写 "person":"人物ID"），网名、简介不能透露真实身份，但说话方式、爱好要符合 TA 的人设；不合适就一个都不要放（已故、失踪、明显不会用的人不要放）。
${Object.values(a.people).filter((p) => !p.status).map((p) => `- ${p.id}｜${p.name}：${p.summary}${p.speechStyle ? `｜说话风格：${p.speechStyle}` : ""}`).join("\n")}` : "";
  const user = [
    `【当前剧情时间】
${describeNow(storyNow(a, chat))}`,
    `【世界观摘录（只用来决定平台和人像不像这个世界）】
${lore.slice(0, 800) || "（无）"}`,
    `【{{user}} 的匿名资料】
网名：${me.nick}｜${me.age} 岁｜想认识：${me.want === "all" ? "不限" : me.want === "male" ? "男生" : "女生"}｜想找：${me.looking}
简介：${me.bio || "（没写）"}
标签：${me.tags.join("、") || "（无）"}`,
    `【已经刷到过的（不要重复）】
${seen}${known}`,
    `任务：生成 6~8 个附近的人的资料卡。可选的资料问题：${PROMPT_QS.join("、")}（每人挑 1~3 个回答）。
interest 写 0.05~0.95：这个人看到{{user}}的资料后有多大可能也喜欢 TA（按两人资料合不合，大多数人在 0.2~0.6）；likedMe 写 true 表示 TA 已经先喜欢了{{user}}（最多一两个）。voice 写这个人打字聊天的样子（一句话）。look 写照片上看得到的样子（一句，客观）。
输出格式：{"profiles":[{"nick":"","gender":"male | female | other","age":0,"dist":0,"bio":"","tags":[""],"prompts":[{"q":"","a":""}],"look":"","voice":"","interest":0,"likedMe":false}]}`
  ].join("\n\n");
  const sub = (s) => s.replaceAll("{{user}}", names2.user).replaceAll("{{char}}", names2.char);
  return { system: sub(RULES), user: sub(user) };
}
function buildDatingChatPrompt(a, chat, matchId, names2) {
  const d = datingOf(a);
  const p = d.profiles.find((x) => x.id === matchId);
  const m = d.matches.find((x) => x.id === matchId);
  if (!p || !m || !d.me) return null;
  const person = p.person ? a.people[p.person] : void 0;
  const me = d.me;
  const user = [
    `【你】网名「${p.nick}」｜${p.age} 岁｜${p.bio}｜标签：${p.tags.join("、")}${p.prompts.length ? `
资料问答：${p.prompts.map((x) => `${x.q}：${x.a}`).join("；")}` : ""}
打字的样子：${p.voice || "普通"}${person ? `
你其实是 ${person.name}：${person.summary}${person.speechStyle ? `｜说话风格：${person.speechStyle}` : ""}${personNotes(person)}
你在约会软件上用的是匿名身份，不会主动暴露自己是谁；你不知道对面这个匿名的人是谁，也不要猜成你认识的人。` : ""}`,
    `【现在】
${describeNow(storyNow(a, chat))}`,
    `【对方的匿名资料（你只知道这些）】
网名：${me.nick}｜${me.age} 岁｜想找：${me.looking}
简介：${me.bio || "（没写）"}
标签：${me.tags.join("、") || "（无）"}`,
    `【你们在 App 里的聊天】
${m.msgs.slice(-24).map((x) => `${x.who === "me" ? "对方" : "你"}：${x.text}`).join("\n") || "（刚配对，还没说话）"}`,
    `任务：对方刚发了消息（或者刚配对）。按你的性格、对对方的兴趣（${Math.round(p.interest * 100)}%）和此刻的时间决定怎么回：可以回一两条，可以晚点回（返回空数组），兴趣很低或者对方让你不舒服可以取消配对（unmatch 写 true，最好先说一句）。刚认识的陌生人不会马上很热情，也不会马上要联系方式或见面。
输出格式：{"msgs":["<你发的消息>"],"unmatch":false}`
  ].join("\n\n");
  const sub = (s) => s.replaceAll("{{user}}", names2.user).replaceAll("{{char}}", names2.char);
  return { system: sub(RULES), user: sub(user) };
}
function datingSummary(a, who3) {
  const d = a.dating;
  if (!d?.me) return [];
  const live = d.matches.filter((m) => !m.ended && m.msgs.length);
  if (!live.length) return [];
  const lines = [`{{user}} 在用一个匿名约会 App（只有 {{user}} 自己知道），网名「${d.me.nick}」，正在和 ${live.length} 个匿名的人聊天`];
  for (const m of live.slice(0, 4)) {
    const p = d.profiles.find((x) => x.id === m.id);
    if (!p) continue;
    const last = m.msgs.at(-1);
    lines.push(`  · 「${p.nick}」${p.age} 岁，聊了 ${m.msgs.length} 条，最后一条是${last.who === "me" ? "{{user}}" : "对方"}发的：${last.text.slice(0, 40)}${p.person ? `（这个匿名的人其实是 ${who3(p.person)}；TA 不知道对面是 {{user}}，{{user}} 也不知道是 TA）` : ""}`);
  }
  return lines;
}

// src/core/context.ts
var GAME_NAMES = { gomoku: "五子棋", truth: "真心话大冒险", guess: "你说我猜", soup: "海龟汤", chain: "接龙" };
var INJECT_TYPES = ["game.result", "call.log", "dm.send", "group.send", "transfer.send", "transfer.accept", "transfer.return", "moment.post", "moment.comment", "moment.like", "group.create", "group.invite", "group.leave", "group.kick", "group.rename", "contact.request", "contact.respond", "contact.add", "msg.recall", "pat", "redpacket.send", "redpacket.grab", "dm.read", "calendar.add"];
function who(a, id) {
  return id === "user" ? "{{user}}" : displayName(a, id);
}
function contentOf(e) {
  return richLabel(e.payload);
}
function describeEvent(a, e, opts = {}) {
  if (e.type.startsWith("sq.")) return opts.sq ? describeSquare(a, opts.sq, e, (id) => who(a, id)) : "";
  const unread = opts.read === false && e.actor !== "user" ? "（{{user}} 尚未查看）" : "";
  const gname = (gid) => opts.groupNames?.get(String(gid)) ?? "群聊";
  switch (e.type) {
    case "dm.send":
      return e.actor === "user" ? `私聊 {{user}} → ${who(a, String(e.payload.to))}：${contentOf(e)}` : `私聊 ${who(a, e.actor)} → {{user}}：${contentOf(e)}${unread}`;
    case "group.send":
      return `群「${gname(e.payload.group)}」${who(a, e.actor)}：${contentOf(e)}${unread}`;
    case "transfer.send":
      return `转账 ${who(a, e.actor)} → ${who(a, String(e.payload.to))} ${formatMoney(Number(e.payload.amount))}${e.payload.note ? `（备注：${String(e.payload.note)}）` : ""}${unread}`;
    case "transfer.accept":
      return `${who(a, e.actor)} 收下了一笔转账`;
    case "transfer.return":
      return `${who(a, e.actor)} 退还了一笔转账`;
    case "moment.post":
      return `朋友圈 ${who(a, e.actor)} 发布：${String(e.payload.text ?? "")}${e.payload.image ? ` [图片：${String(e.payload.image)}]` : ""}${e.payload.visibility === "private" ? "（仅自己可见）" : ""}`;
    case "moment.comment":
      return `朋友圈 ${who(a, e.actor)} 评论：${String(e.payload.text ?? "")}`;
    case "moment.like":
      return `朋友圈 ${who(a, e.actor)} 点了赞`;
    case "group.create":
      return `建立了群聊「${String(e.payload.name ?? "")}」`;
    case "group.invite":
      return `群「${gname(e.payload.group)}」有新成员加入`;
    case "group.leave":
      return `${who(a, e.actor)} 退出了群「${gname(e.payload.group)}」`;
    case "group.kick":
      return `${who(a, e.actor)} 把 ${(e.payload.members ?? []).map((m) => who(a, m)).join("、")} 移出了群「${gname(e.payload.group)}」`;
    case "group.rename":
      return `${who(a, e.actor)} 把群名改成了「${String(e.payload.name ?? "")}」`;
    case "contact.request":
      return `${who(a, e.actor)} 向 ${who(a, String(e.payload.to))} 发送了好友申请${e.payload.greeting ? `：“${String(e.payload.greeting)}”` : ""}`;
    case "contact.respond":
      return `${who(a, e.actor)} ${e.payload.action === "accept" ? "通过了" : "没有通过"}好友申请`;
    case "contact.add":
      return `{{user}} 和 ${who(a, String(e.payload.personId))} 成为了联系人`;
    case "msg.recall": {
      const t = a.events.find((x) => x.id === e.payload.target);
      return `${who(a, e.actor)} 撤回了一条消息${t ? `（原内容：${contentOf(t)}；对方可能已经看到）` : ""}`;
    }
    case "pat": {
      const t = String(e.payload.target);
      const where = e.payload.group ? `在群「${gname(e.payload.group)}」里` : "在私聊里";
      return `${who(a, e.actor)} ${where}拍了拍${t === e.actor ? "自己" : who(a, t)}`;
    }
    case "redpacket.send": {
      const where = e.payload.group ? `在群「${gname(e.payload.group)}」发了${e.payload.mode === "lucky" ? "拼手气" : "普通"}红包（${Number(e.payload.count ?? 1)} 个）` : `给 ${who(a, String(e.payload.to))} 发了红包`;
      return `${who(a, e.actor)} ${where}，共 ${formatMoney(Number(e.payload.amount))}「${String(e.payload.note ?? "")}」${unread}`;
    }
    case "redpacket.grab":
      return `${who(a, e.actor)} 领取了红包`;
    case "dm.read":
      return `${who(a, e.actor)} 看了 {{user}} 的消息，暂时没有回复`;
    case "game.result":
      return `{{user}} 和 ${who(a, String(e.payload.with))} 在手机上玩了${String(e.payload.kindName ?? GAME_NAMES[String(e.payload.kind)] ?? "小游戏")}：${String(e.payload.result ?? "")}${e.payload.highlight ? `（${String(e.payload.highlight)}）` : ""}`;
    case "call.log":
      return describeCall(callFromEvent(e), (id) => who(a, id));
    case "calendar.add":
      return `日历记下：${String(e.payload.date ?? "")}${e.payload.time ? ` ${String(e.payload.time)}` : ""} ${String(e.payload.title ?? "")}`;
    default:
      return "";
  }
}
function describeNow(t) {
  if (t.source === "real") return "（还不知道剧情时间）";
  const p = parts(t.minutes);
  const l = lunarOf(t.minutes);
  return `${t.label ? `${t.label}（约 ` : ""}${p.y}年${p.m}月${p.d}日 ${WEEKDAYS[p.wd]}${t.label ? "）" : ""}${l ? ` 农历${l.month}${l.day}` : ""} ${timeStr(p)}${t.place ? `，地点：${t.place}` : ""}${t.weather ? `，天气：${t.weather}` : ""}`;
}
function upcomingLines(a, chat, now2, days, real) {
  if (now2.source === "real") return [];
  return upcoming(a, chat, now2.minutes, days, { real }).map((u) => {
    const p = parts(u.minutes);
    const when = u.inDays === 0 ? "今天" : u.inDays === 1 ? "明天" : `${p.m}月${p.d}日（${WEEKDAYS[p.wd]}）`;
    const it = u.item;
    const with_ = it.people?.length ? `，和 ${it.people.map((x) => displayName(a, x)).join("、")}` : "";
    return `${when}：${it.title}${it.time ? ` ${it.time}${it.end ? `–${it.end}` : ""}` : ""}${it.place ? ` @${it.place}` : ""}${with_}${it.from === "user" ? "（{{user}} 自己记的，只有 {{user}} 知道，除非告诉过别人）" : ""}${it.note ? `（${it.note}）` : ""}`;
  });
}
var MAX_NEW_IN_INJECTION = 40;
var HISTORY_PER_CONV = 4;
function buildInjection(a, chat, opts = {}) {
  const groups = groupStates(a, chat);
  const groupNames = new Map([...groups].map(([k, g]) => [k, g.name]));
  const sq = squareState(a, chat);
  const effective2 = a.events.filter((e) => (INJECT_TYPES.includes(e.type) || squareRelated(a, sq, e)) && isEventEffective(a, e, chat));
  const fresh = effective2.filter((e) => !isCounted(e, chat)).slice(-MAX_NEW_IN_INJECTION);
  const freshIds = new Set(fresh.map((e) => e.id));
  const convOf = (e) => e.payload.group ? `grp_${String(e.payload.group)}` : `dm_${e.actor === "user" ? String(e.payload.to) : e.actor}`;
  const recalled = recalledMap(a, chat);
  const isRead = (e) => e.seq <= (a.convs[convOf(e)]?.readSeq ?? 0);
  const out = [];
  if (fresh.length) {
    out.push(
      "【手机：本轮之前新发生的互动】",
      "以下是 {{user}} 手机上已经实际发生、尚未在剧情中体现的事。它们是既定事实，请在本轮剧情和变量判断中按角色设定自然考虑；不要重复描写成新发生，也不要让人物知道他们无从得知的内容。转账以记录状态为准。",
      "隐私：手机里的内容默认只有当事人知道。私聊只有双方知道，群聊只有群成员知道；{{user}} 自己的购物、账单、日历、听歌、相册、备忘录、匿名账号和约会软件只有 {{user}} 知道。除非 {{user}} 分享过、当面说过或让人看到了手机，其他人物不会知道。",
      ...fresh.map((e) => `- ${describeEvent(a, e, { read: isRead(e), groupNames, sq })}`)
    );
  }
  const history = [];
  for (const conv of Object.values(a.convs)) {
    const msgs = effective2.filter((e) => (e.type === "dm.send" || e.type === "group.send") && !freshIds.has(e.id) && !a.deletedEvents.includes(e.id) && !recalled.has(e.id) && e.seq > conv.clearedSeq && convOf(e) === conv.id).slice(-HISTORY_PER_CONV);
    history.push(...msgs.map((e) => `- ${describeEvent(a, e, { groupNames })}`));
  }
  const pending = [...transferStates(a, chat).values()].filter((t) => t.status === "pending" && !freshIds.has(t.eventId));
  history.push(...pending.map((t) => `- 仍待领取的转账：${who(a, t.from)} → ${who(a, t.to)} ${formatMoney(t.amount)}`));
  for (const p of redPacketStates(a, chat).values()) {
    if (p.grabs.length >= p.shares.length || freshIds.has(p.eventId)) continue;
    history.push(`- 还没领完的红包：${who(a, p.from)} ${p.group ? `在群「${groupNames.get(p.group) ?? ""}」` : `给 ${who(a, p.to ?? "")}`}（已领 ${p.grabs.length}/${p.count}）`);
  }
  if (a.sqMe?.name && sq.posts.size) history.push(`- {{user}} 在广场（公开社交平台）的网名是「${a.sqMe.name}」@${a.sqMe.handle}，粉丝 ${sq.followers.size}；${a.sqMe.public ? "认识 {{user}} 的人知道这个账号是 TA" : "路人和认识的人都不知道这个账号是 {{user}}，除非剧情里公开过"}${a.sqMe.locked ? "；帖子受保护，只有关注者能看到" : ""}`);
  const shop = shopState(a, chat);
  for (const o of shop.orders.slice(0, 20)) {
    const recent = o.stage !== "delivered" || shop.now - (o.at + o.span) < 3 * 1440;
    if (recent && !(o.refunded && o.to === "user")) history.push(`- ${describeOrder(a, o, (id) => who(a, id), shop.now)}`);
  }
  const ms = mailState(a, chat);
  for (const m of ms.mails.slice(0, 12)) if (!m.delivered || ms.now - m.arrive < 3 * 1440) history.push(`- ${describeMail(m, (id) => who(a, id), ms.now)}`);
  for (const g of shop.received.slice(0, 10)) if (g.stage !== "delivered" || shop.now - (g.at + g.span) < 3 * 1440) history.push(`- ${describeGift(g, (id) => who(a, id), shop.now)}`);
  history.push(...datingSummary(a, (id) => who(a, id)).map((l) => l.startsWith("  ") ? l : `- ${l}`));
  if (history.length) out.push("【手机：近期记录（已在剧情中体现，仅供参考，不要重复结算）】", ...history);
  const soon = upcomingLines(a, chat, storyNow(a, chat), 7, opts.festivals ?? true);
  if (soon.length) out.push("【手机日历：接下来 7 天】", ...soon.map((x) => `- ${x}`));
  return { text: out.join("\n"), newEventIds: fresh.map((e) => e.id) };
}
function markCounted(a, eventIds, anchor) {
  let changed = false;
  for (const e of a.events) {
    if (eventIds.includes(e.id) && (e.countedBy?.mid !== anchor.mid || e.countedBy?.swipe !== anchor.swipe)) {
      e.countedBy = { ...anchor };
      changed = true;
    }
  }
  return changed;
}
var RULES2 = `你是“小手机”插件的后台更新器。你不写剧情，只根据给定资料，判断{{user}}手机上是否需要新增内容，并按格式输出候选提议。程序会校验后才正式生效。

${SHARED_RULES}

硬性规则：
1. 只引用下方列出的 ID（人物、群、动态、转账、消息）；需要新人物时先用 person.create 提议，再用 "$ref" 在同批引用。
2. 区分两类来源：
   - origin "extracted"：正文里已经明确发生的手机动作，忠实提取，保留原文，不改写、不重复。
   - origin "npc_initiative"：人物基于人设、关系和刚发生的事主动做的事。必须符合人设、所在时间地点和知识范围；不能替{{user}}承诺、消费，也不能编造未发生的共同经历。
3. {{user}} 的发言只能来自正文或玩家输入中明确的内容（actor "user"，origin "extracted"，content.quote 为 true，text 为玩家原话）。“想发”“打了又删”“没有发”都不算。指代或内容不清时用 kind "unsure" 并写 missing。{{user}} 的转账只能提出待确认（actor "user"），由玩家自己在手机里确认。
4. 提到过去已发生的消息时用 kind "refers"，refers 填事件 ID，不要当成新消息。
5. 人设与分寸：严格遵守上面的共用规则 A~E。另外，同一个人一轮里主动做的事一般不超过一两件；转账、红包、送礼、拍一拍、撤回、改人设都是偶尔才有的事。程序会自动丢掉带动作描写、过长、表情过多、和自己最近说过的话几乎一样的消息。
6. 没有合理的新内容就返回空数组。不是每个人每轮都要说话。图片只用文字描述，写在 content.image。
7. 只能给已是联系人、且未被拉黑的人物生成私聊、转账和朋友圈内容。
8. 消息形式：除了 content.text，人物也可以发 content.voice（语音，写说的话）、content.location（位置，写地点名）、content.sticker（表情，只能写【可用表情】里列出的含义之一）、content.image（图片描述）。每条只用一种。私聊也可以用 replyTo 引用某条消息。
9. 群聊：成员之间可以互相接话、讨论安排，不必每句都对着{{user}}；replyTo 可填被回复的消息 ID。只给{{user}}仍在其中的群生成消息。
10. 朋友圈：人物可以按性格发动态、给可见的动态点赞或评论；不是每个人都要参与，普通动态可以没人回应。不能替{{user}}发圈、点赞或评论。
11. 分享：{{user}}分享来的文章、链接、动态、聊天记录，人物要真的“看了内容”再回应：怎么回由这个人的性格、兴趣和与{{user}}的关系决定（同一个人前后要一致，不感兴趣也可以只回一句或不回），不要每次都用同一种反应；群里不同的人看法可以不同、互相接话。人物也可以用 content.share（title、desc）分享自己看到的东西。{{user}}分享的小说片段，人物按自己的阅读口味和性格去读、去评，像真的读过这段一样，就内容本身说话，不要硬扯到自己和{{user}}的关系上，只能根据分享出来的内容说话，不要假装知道后面的情节，也不要替{{user}}剧透。{{user}}分享的歌（source 为 music），人物按自己的音乐口味和性格回应：只针对分享出来的歌名、歌词和“听感”描述（节奏、能量、起伏）说话；对这首歌真实的背景知道就可以聊，不知道不要编；没分享的歌词不要接着往下唱。“一起听”时两个人在同一时间听同一首歌，可以像真的在听一样，但别每首都长篇评论。
12. 时间与作息：【当前剧情时间】就是手机上的“现在”。人物按作息和所处场景行动：深夜可能已经睡了，上课、上班、开会时回得慢或不回，早上可能道早安；不要在不合理的时间秒回。
13. 已读不回：人物看到{{user}}的消息、但按性格暂时不想回或不方便回，可以用 dm.read。
14. 人物在消息里说“转给你了”只是文字，不产生到账；真正的转账要单独用 transfer.send，并在 basis 写明合理原因，金额符合人物经济状况。不要为了制造内容而发钱。
15. 收到{{user}}的转账时，人物可以按人设用 transfer.respond 收下（accept）或退还（return），也可以暂时不处理。
16. 红包：人物可以按人设和场合用 redpacket.send 发红包（私聊 to "user"；群里写 group、count 个数、mode "lucky" 拼手气或 "normal"），basis 写原因，不要随意发钱。能领的人可以用 redpacket.grab 领取（packet 填红包 ID）；群红包手快有手慢无，不是每个人都要领。
17. 收到{{user}}的好友申请时，人物按人设和与{{user}}的关系用 contact.respond 通过（accept）或不通过（decline），也可以暂时不处理；通过后可以接着发一句私聊。人物也可以在剧情里有认识契机时用 contact.request 向{{user}}发好友申请（不能直接成为联系人）。
18. 群成员可以按人设退群（group.leave，basis 写原因），但不要随意让人退群。
19. 人物可以用 pat 拍一拍（target 填 "user" 或人物 ID，群里加 group），也可以用 msg.recall 撤回自己刚发的消息（refers 填消息 ID），但都要符合性格，不要频繁使用。看到{{user}}撤回的消息，人物可以按是否看到来反应。
20. 人设变化：当剧情（含下方长期记忆）显示某人对{{user}}的态度、关系、性格或说话方式已经发生了**持续的**明显变化（不是一时情绪），用 person.evolve 更新人设：person.summary 写新的完整人设（保留仍然成立的部分），person.speechStyle 写新的说话习惯（没变就省略），basis 写剧情依据。不要频繁改，没有变化就不要提。
21. 更新时间：reply 模式下，如果正文让日期、时间、地点或天气明显变了，用 clock.set 更新（date 写 YYYY-MM-DD，time 写 HH:mm，只写能确定的部分；架空历法可以另写 label 原文；place 地点，weather 天气）。剧情时间未知时，从正文推断一个合理的时间。没有变化就不要提。
22. 日历：正文里约好的事（见面、考试、约会）或提到的纪念日，用 calendar.add 记下：title 标题，date 换算成具体日期 YYYY-MM-DD，可选 time、note，members 填参与的人物 ID。临近的节日、生日、约定，人物可以自然地提起或准备。
23. 给{{user}}买东西：正文里写到人物给{{user}}买了、寄了、网购了东西（origin "extracted"），或者人物按人设、关系和经济条件主动想送（origin "npc_initiative"，要克制，不要频繁送），用 shop.gift：actor 是买的人，item 写 name 名称、desc 一句描述、image 外观、days 几天送到（同城可以 0.1~0.5），可选 note 附言、anonymous 匿名。这是对方花自己的钱，不动{{user}}的钱包。礼物在路上时人物可以提一句“快递到了没”，送到后可以问{{user}}喜不喜欢。
24. 信件 / 邮件：人物也可以按性格和剧情，偶尔用 mail.send 给{{user}}写一封邮件或信（content.text 写正文，subject 主题，style 为 "email" 或 "letter"，书信写 days 表示路上要几天；回信写 replyTo）。只有真的有话要长篇说、或者世界观里本来就写信时才用，日常短话发消息。没送到的信，收信人不知道内容。正文里明确写到{{user}}收到了学校、公司、平台等不在人物列表里的人或机构的邮件，用 origin "extracted"、actor "ext"、from 写 {"name":"…","addr":"…"}、cat 写 school / work / service / personal / other 记下来；人物列表里的人不能用 ext。
25. 电话：人物可以按性格和处境给{{user}}打电话（call.ring，call 写 "voice" 语音或 "video" 视频，content.text 写接通后的第一句，voicemail 写没接通时的留言，可省略）。只在打电话比发消息更自然时才打：急事、说不清、想听声音、TA 本来就爱打电话、{{user}}之前打来没接到要回电；深夜、对方在上课上班时要有理由。很少用，一批最多一个。正文里明确写到打过的电话用 call.log（origin "extracted"，actor 是打电话的人，with 写另一方，summary 一句话概括），不要再提 call.ring。

输出格式（只输出这一个块，不要其他文字）：
<stphone_update>
{"v":${PROTOCOL_VERSION},"proposals":[
  {"ref":"m1","type":"dm.send","kind":"new","origin":"npc_initiative","actor":"<人物ID>","to":"user","content":{"text":"…"},"basis":"一句话依据"},
  {"ref":"u1","type":"dm.send","kind":"new","origin":"extracted","actor":"user","to":"<人物ID>","content":{"text":"玩家原话","quote":true}},
  {"ref":"g1","type":"group.send","kind":"new","origin":"npc_initiative","group":"<群ID>","actor":"<人物ID>","content":{"text":"…"},"replyTo":"<可选：消息ID>"},
  {"ref":"p1","type":"moment.post","origin":"npc_initiative","actor":"<人物ID>","content":{"text":"…","image":"可选：图片描述"}},
  {"ref":"l1","type":"moment.like","origin":"npc_initiative","actor":"<人物ID>","post":"<动态ID>"},
  {"ref":"c1","type":"moment.comment","origin":"npc_initiative","actor":"<人物ID>","post":"<动态ID>","content":{"text":"…"},"replyTo":"<可选：评论ID>"},
  {"ref":"t1","type":"transfer.send","origin":"npc_initiative","actor":"<人物ID>","to":"user","amount":"<金额>","note":"<备注>","basis":"<原因>"},
  {"ref":"r1","type":"transfer.respond","origin":"npc_initiative","actor":"<人物ID>","transfer":"<转账ID>","action":"accept"},
  {"ref":"n1","type":"person.create","kind":"new","origin":"extracted","person":{"name":"…","summary":"一句设定"}},
  {"ref":"k1","type":"contact.add","kind":"new","origin":"extracted","to":"$n1"},
  {"ref":"q1","type":"group.create","origin":"extracted","name":"群名","members":["<人物ID>","<人物ID>"]},
  {"ref":"f1","type":"contact.respond","origin":"npc_initiative","actor":"<人物ID>","action":"accept"},
  {"ref":"f2","type":"contact.request","origin":"npc_initiative","actor":"<人物ID>","content":{"text":"打招呼的话"}},
  {"ref":"x1","type":"group.leave","origin":"npc_initiative","actor":"<人物ID>","group":"<群ID>","basis":"原因"},
  {"ref":"v1","type":"dm.send","kind":"new","origin":"npc_initiative","actor":"<人物ID>","to":"user","content":{"voice":"语音里说的话"}},
  {"ref":"s1","type":"dm.send","kind":"new","origin":"npc_initiative","actor":"<人物ID>","to":"user","content":{"sticker":"表情含义"}},
  {"ref":"h1","type":"redpacket.send","origin":"npc_initiative","actor":"<人物ID>","group":"<群ID>","amount":"<总金额>","count":"<个数>","mode":"lucky 或 normal","note":"<祝福语>","basis":"<原因>"},
  {"ref":"h2","type":"redpacket.grab","origin":"npc_initiative","actor":"<人物ID>","packet":"<红包ID>"},
  {"ref":"y1","type":"pat","origin":"npc_initiative","actor":"<人物ID>","target":"user"},
  {"ref":"e1","type":"person.evolve","origin":"npc_initiative","actor":"<人物ID>","person":{"summary":"新的完整人设","speechStyle":"新的说话习惯（可省略）"},"basis":"剧情依据"},
  {"ref":"z2","type":"dm.send","kind":"new","origin":"npc_initiative","actor":"<人物ID>","to":"user","content":{"share":{"title":"标题","desc":"内容摘要"}}},
  {"ref":"t1","type":"clock.set","origin":"extracted","date":"<YYYY-MM-DD>","time":"<HH:mm>","place":"<地点>","weather":"<天气>","basis":"<正文依据>"},
  {"ref":"d1","type":"dm.read","origin":"npc_initiative","actor":"<人物ID>"},
  {"ref":"a1","type":"calendar.add","origin":"extracted","title":"<约好的事>","date":"<YYYY-MM-DD>","time":"<HH:mm，可省略>","members":["<人物ID>"]},
  {"ref":"b1","type":"shop.gift","origin":"extracted","actor":"<人物ID>","item":{"name":"<商品名>","desc":"<一句描述>","image":"<外观>","days":"<几天送到>"},"note":"<附言，可省略>","basis":"<正文依据>"},
  {"ref":"w1","type":"mail.send","origin":"npc_initiative","actor":"<人物ID>","style":"email 或 letter","subject":"<主题>","days":"<书信路上几天>","content":{"text":"<信的正文>"},"basis":"<依据>"},
  {"ref":"w2","type":"mail.send","origin":"extracted","actor":"ext","from":{"name":"<机构或人>","addr":"<邮箱>"},"cat":"school","subject":"<主题>","content":{"text":"<正文>"},"basis":"<正文依据>"},
  {"ref":"c2","type":"call.ring","origin":"npc_initiative","actor":"<人物ID>","call":"voice","content":{"text":"<接通后的第一句>"},"voicemail":"<没接时的留言，可省略>","basis":"<为什么打电话>"},
  {"ref":"z1","type":"msg.recall","origin":"npc_initiative","actor":"<人物ID>","refers":"<自己发的消息ID>"}
]}
</stphone_update>`;
function buildUpdatePrompt(a, chat, input) {
  const groups = groupStates(a, chat);
  const groupNames = new Map([...groups].map(([k, g]) => [k, g.name]));
  const nowForBusy = storyNow(a, chat);
  const people = Object.values(a.people).map((p) => {
    const busy = nowForBusy.source === "real" ? "" : busyLine(a, chat, p.id, nowForBusy.minutes);
    const c = a.contacts[p.id];
    const rel = p.status ? p.status === "dead" ? "已故（不能有任何手机行为）" : "失踪/联系不上（不能有任何手机行为）" : c ? c.blocked ? "联系人（本 App 已拉黑）" : "联系人" : "非联系人";
    return `- ${p.id}｜${p.name}${p.aliases.length ? `（别名：${p.aliases.join("、")}）` : ""}｜${rel}｜${p.summary}${p.speechStyle ? `｜说话风格：${p.speechStyle}` : ""}${busy ? `｜${busy}（课表 / 排班，回消息要考虑）` : ""}${personNotes(p)}`;
  });
  const narrow = input.scopePersonId || input.scopeGroupId || input.scopeMoments;
  const tl = timeline(a, chat);
  const stamp = (e) => {
    const t = tl.at.get(e.id);
    return t !== void 0 && tl.now.source !== "real" ? `(${chatTimeLabel(t, tl.now.minutes)}) ` : "";
  };
  const recentDm3 = [];
  for (const conv of Object.values(a.convs)) {
    if (conv.kind === "group" || !a.people[conv.personId]) continue;
    if (narrow && conv.personId !== input.scopePersonId) continue;
    const msgs = a.events.filter((e) => ["dm.send", "transfer.send", "redpacket.send", "pat", "msg.recall"].includes(e.type) && !e.payload.group && isEventEffective(a, e, chat) && (e.actor === conv.personId || e.payload.to === conv.personId || e.type === "msg.recall" && e.actor === "user")).slice(-8);
    if (!msgs.length) continue;
    recentDm3.push(`与 ${displayName(a, conv.personId)}（${conv.personId}）：（只有 TA 和 {{user}} 知道）`);
    for (const e of msgs) recentDm3.push(`  [${e.id}] ${stamp(e)}${describeEvent(a, e, { groupNames })}`);
  }
  const groupLines = [];
  for (const g of groups.values()) {
    if (narrow && g.id !== input.scopeGroupId) continue;
    groupLines.push(`群 ${g.id}｜${g.name}｜只有群成员知道｜成员：${g.members.map((m) => `${displayName(a, m)}(${m})`).join("、")}${g.userIn ? "" : "｜{{user}} 已退群"}`);
    const msgs = a.events.filter((e) => ["group.send", "redpacket.send", "pat"].includes(e.type) && e.payload.group === g.id && isEventEffective(a, e, chat)).slice(-10);
    for (const e of msgs) groupLines.push(`  [${e.id}] ${stamp(e)}${e.type === "group.send" ? `${who(a, e.actor)}：${contentOf(e)}` : describeEvent(a, e, { groupNames })}`);
  }
  const momentLines = [];
  if (!narrow || input.scopeMoments) {
    for (const m of momentStates(a, chat).slice(0, 6)) {
      if (m.actor !== "user" && (!a.contacts[m.actor] || a.contacts[m.actor].blocked)) continue;
      momentLines.push(`动态 ${m.id}｜${who(a, m.actor)}：${m.text}${m.image ? ` [图片：${m.image}]` : ""}${m.visibility === "private" ? "（仅自己可见，别人看不到）" : ""}`);
      if (m.likes.length) momentLines.push(`  赞：${m.likes.map((x) => who(a, x)).join("、")}`);
      for (const c of m.comments.slice(-6)) momentLines.push(`  评论 [${c.eventId}] ${who(a, c.actor)}：${c.text}`);
    }
  }
  const unanswered = [];
  for (const conv of Object.values(a.convs)) {
    const evs = a.events.filter((e) => isEventEffective(a, e, chat) && ["dm.send", "group.send", "transfer.send", "redpacket.send", "pat"].includes(e.type) && (conv.kind === "group" ? e.payload.group === conv.personId : !e.payload.group && (e.actor === conv.personId || e.payload.to === conv.personId)));
    const last = evs.at(-1);
    if (last?.actor === "user") unanswered.push(conv.kind === "group" ? `群「${groupNames.get(conv.personId) ?? ""}」` : `${displayName(a, conv.personId)}(${conv.personId})`);
  }
  const pendingToNpc = [...transferStates(a, chat).values()].filter((t) => t.status === "pending" && t.from === "user");
  const pendingRequests = friendRequests(a, chat).filter((r) => r.status === "pending" && r.from === "user");
  const wallet = walletState(a, chat);
  const openPackets = [...redPacketStates(a, chat).values()].filter((p) => p.grabs.length < p.shares.length && (!narrow || p.group === input.scopeGroupId || p.to === input.scopePersonId || p.from === input.scopePersonId));
  const task = input.mode === "reply" ? `任务：阅读本轮玩家输入和正文回复，提取其中明确发生的手机动作，并判断是否有人物会合理地主动发来消息、在群里说话、发朋友圈或互动。${input.parsedChat ? "正文里用固定格式写的线上聊天，程序已经记进手机（见上面的私聊记录），不要再提取一遍。" : ""}${unanswered.length ? `另外，{{user}} 之前在手机上发给 ${unanswered.join("、")} 的消息还没有得到回应，请按这段剧情之后的时间和各自的状态，判断他们会不会回、回什么。` : ""}` : input.mode === "refresh" ? `任务：玩家点击了刷新（范围：${input.scopePersonId ? `与 ${displayName(a, input.scopePersonId)} 的私聊` : input.scopeGroupId ? `群「${groupNames.get(input.scopeGroupId) ?? ""}」` : input.scopeMoments ? "朋友圈" : "全部会话"}）。判断此刻是否有人物会合理地发来新内容。刷新不代表时间推进，人物也不知道玩家点了刷新。没有就返回空数组。` : input.scopeGroupId ? `任务：{{user}} 刚在群「${groupNames.get(input.scopeGroupId) ?? ""}」里发了消息。判断群成员此刻是否会接话、谁会接、说什么（可以没人回，也可以成员之间互相聊）。` : input.scopeMoments ? "任务：{{user}} 刚在朋友圈发了动态或评论。判断哪些能看到的联系人会合理地点赞或评论（可以没人回应）。" : input.mailArrived && input.scopePersonId ? `任务：{{user}} 写给 ${displayName(a, input.scopePersonId)} 的${input.mailArrived.style === "email" ? "邮件" : "信"}刚刚送到了。TA 什么时候看、看完怎么回，都按 TA 的性格、作息和两人的关系来：可以回一封（mail.send，style 用 "${input.mailArrived.style}"，${input.mailArrived.style === "letter" ? "写 days 表示回信路上要几天，" : ""}replyTo 填 "${input.mailArrived.id}"，content.text 写正文，subject 可选），也可以只发条消息说收到了，或者暂时不回。回信要用 TA 写信时的口吻，比聊天正式、完整，但不要文绉绉地套模板。
信的内容：
${input.mailArrived.text}` : input.callMissed && input.scopePersonId ? `任务：{{user}} 刚才给 ${displayName(a, input.scopePersonId)} 打电话，TA 没接到。${input.callMissed}
TA 什么时候看到未接来电、要不要回，按 TA 此刻的状态、性格和两人的关系来：可以回个电话（call.ring，第一句要接得上“刚才没接到”），可以发条消息，也可以暂时不理。` : input.giftArrived && input.scopePersonId ? `任务：{{user}} 送给 ${displayName(a, input.scopePersonId)} 的礼物刚刚送到了：${input.giftArrived}。按 TA 的性格、两人现在的关系和 TA 此刻的状态，判断 TA 会不会发消息、说什么。用 TA 平时说话的方式自然回应，不要套固定反应（比如每次都嘴硬、每次都很感动）；也可以先不回。匿名送的，TA 不知道是谁送的。` : input.scopePersonId && pendingRequests.some((r) => r.to === input.scopePersonId) ? `任务：{{user}} 刚向 ${displayName(a, input.scopePersonId)} 发了好友申请。按人设和两人的关系判断对方此刻会不会通过（也可以暂时不处理），通过的话可以顺便发一句话。` : `任务：{{user}} 刚在手机上给 ${input.scopePersonId ? displayName(a, input.scopePersonId) : "对方"} 发了消息${pendingToNpc.some((t) => t.to === input.scopePersonId) ? "（其中有待领取的转账）" : ""}。判断对方此刻是否会回复、回复什么（可以不回、晚点回，或只回一两句），符合人设和当前状态。`;
  const soon = upcomingLines(a, chat, tl.now, 14, input.festivals ?? true);
  const sections = [
    `【隐私】下面每一段都写了谁知道。人物只能用 TA 自己知道的内容：A 不会知道 {{user}} 和 B 的私聊、通话、信件和礼物；{{user}} 的购物、账单、日历、听歌、约会软件、匿名账号只有 {{user}} 知道，除非 {{user}} 分享过或在剧情里说过。`,
    `【当前剧情时间】
${describeNow(tl.now)}${soon.length ? `
日历（接下来两周）：
${soon.map((x) => `- ${x}`).join("\n")}` : ""}`,
    `【角色与世界设定摘录】
${input.lore || "（无）"}`,
    ...input.memory ? [`【长期记忆（来自其他插件，供判断人物现在的状态和关系）】
${input.memory}`] : [],
    `【人物列表】
${people.length ? people.join("\n") : "（暂无人物）"}`,
    `【私聊记录（最近）】
${recentDm3.length ? recentDm3.join("\n") : "（暂无）"}`
  ];
  if (groupLines.length) sections.push(`【群聊】
${groupLines.join("\n")}`);
  if (momentLines.length) sections.push(`【朋友圈（最近）】
${momentLines.join("\n")}`);
  if (pendingToNpc.length) sections.push(`【{{user}} 发出、对方尚未领取的转账】
${pendingToNpc.map((t) => `转账 ${t.id}｜给 ${displayName(a, t.to)}(${t.to})｜${formatMoney(t.amount, wallet.currency)}${t.note ? `｜备注：${t.note}` : ""}`).join("\n")}`);
  if (pendingRequests.length)
    sections.push(`【{{user}} 发出、对方尚未回应的好友申请】
${pendingRequests.map((r) => `给 ${displayName(a, r.to)}(${r.to})${r.greeting ? `｜附言：${r.greeting}` : ""}`).join("\n")}`);
  if (openPackets.length)
    sections.push(
      `【还没领完的红包】
${openPackets.map((p) => `红包 ${p.id}｜${who(a, p.from)} ${p.group ? `发在群「${groupNames.get(p.group) ?? ""}」` : `发给 ${who(a, p.to ?? "")}`}｜${p.note}｜已领 ${p.grabs.length}/${p.count}${p.grabs.length ? `（${p.grabs.map((g) => who(a, g.actor)).join("、")}）` : ""}`).join("\n")}`
    );
  const gifts = shopState(a, chat).orders.filter((o) => o.to !== "user" && !o.refunded && (!narrow || o.to === input.scopePersonId)).slice(0, 6);
  const mailLines = mailState(a, chat);
  const mailRecent = mailLines.mails.filter((m) => (!narrow || m.from === input.scopePersonId || m.to === input.scopePersonId) && (!m.delivered || mailLines.now - m.arrive < 7 * 1440)).slice(0, 6);
  if (mailRecent.length) sections.push(`【信件 / 邮件（只有收发双方知道；没送到的，收信人不知道内容）】
${mailRecent.map((m) => `[${m.eventId}] ${describeMail(m, (id) => `${displayName(a, id)}(${id})`, mailLines.now)}`).join("\n")}`);
  const callsRecent = callState(a, chat).calls.filter((c) => !narrow || c.with === input.scopePersonId).slice(0, 5);
  if (callsRecent.length) sections.push(`【通话记录（最近，只有通话的两个人知道）】
${callsRecent.map((c) => `[${c.id}] ${describeCall(c, (id) => `${displayName(a, id)}(${id})`)}`).join("\n")}`);
  const received = shopState(a, chat).received.filter((g) => !narrow || g.from === input.scopePersonId).slice(0, 4);
  if (received.length) sections.push(`【人物给 {{user}} 买的东西（送的人和 {{user}} 知道）】
${received.map((g) => describeGift(g, (id) => `${displayName(a, id)}(${id})`, shopState(a, chat).now)).join("\n")}`);
  if (gifts.length) {
    const now2 = shopState(a, chat).now;
    sections.push(`【{{user}} 送出的礼物（只有 {{user}} 和收礼的人知道；已签收的，收件人已经拿到；匿名的对方不知道是谁送的，可以猜）】
${gifts.map((o) => describeOrder(a, o, (id) => `${displayName(a, id)}(${id})`, now2)).join("\n")}`);
  }
  if (input.stickers?.length) sections.push(`【可用表情（content.sticker 只能写这些含义）】
${input.stickers.join("、")}`);
  sections.push(`【最近剧情】
${input.recentStory.map((m) => `${m.speaker}：${m.text}`).join("\n") || "（无）"}`);
  if (input.mode === "reply") sections.push(`【本轮玩家输入】
${input.userInput ?? "（无）"}`, `【本轮正文回复】
${input.replyText ?? ""}`);
  sections.push(task);
  const sub = (s) => s.replaceAll("{{user}}", input.userName).replaceAll("{{char}}", input.charName);
  return { system: sub(RULES2), user: sub(sections.join("\n\n")) };
}

// src/core/calls.ts
var RING_MS = 4e4;
var MAX_LINES = 60;
function lineList(v) {
  if (!Array.isArray(v)) return [];
  return v.map((x) => ({ who: x?.who === "user" ? "user" : "them", text: String(x?.text ?? "").slice(0, 300) })).filter((x) => x.text).slice(-MAX_LINES);
}
function callFromEvent(e, at = 0) {
  const p = e.payload;
  const vm = p.voicemail;
  return {
    id: e.id,
    caller: String(p.caller ?? "user"),
    with: String(p.with ?? ""),
    kind: p.kind === "video" ? "video" : "voice",
    result: ["done", "missed", "declined", "cancelled", "unreachable"].includes(String(p.result)) ? p.result : "done",
    secs: Math.max(0, Number(p.secs) || 0),
    lines: lineList(p.lines),
    ...vm?.text ? { voicemail: { who: vm.who === "user" ? "user" : "them", text: String(vm.text) } } : {},
    at,
    seq: e.seq,
    ...p.ring ? { ring: String(p.ring) } : {},
    ...p.summary ? { summary: String(p.summary) } : {}
  };
}
function callState(a, chat, nowMs = Date.now()) {
  const tl = timeline(a, chat);
  const calls = [];
  const handled = /* @__PURE__ */ new Set();
  const rings = [];
  for (const e of a.events) {
    if (e.type !== "call.log" && e.type !== "call.ring" || !isEventEffective(a, e, chat) || a.deletedEvents.includes(e.id)) continue;
    const p = e.payload;
    if (e.type === "call.ring") {
      rings.push({ e: { ringId: e.id, from: e.actor, kind: p.kind === "video" ? "video" : "voice", open: String(p.open ?? ""), voicemail: String(p.voicemail ?? ""), createdAt: e.createdAt }, seq: e.seq });
      continue;
    }
    if (p.ring) handled.add(String(p.ring));
    calls.push(callFromEvent(e, tl.at.get(e.id) ?? tl.now.minutes));
  }
  calls.sort((x, y) => y.seq - x.seq);
  const open = rings.filter((r) => !handled.has(r.e.ringId));
  const ringing = open.filter((r) => nowMs - r.e.createdAt < RING_MS).at(-1)?.e ?? null;
  const expired = open.filter((r) => nowMs - r.e.createdAt >= RING_MS).map((r) => r.e);
  return { calls, ringing, expired, now: tl.now.minutes };
}
function callBlocker(a, pid) {
  const p = a.people[pid];
  if (!p) return "人物不存在";
  if (p.status) return "您拨打的号码暂时无法接通";
  const c = a.contacts[pid];
  if (!c) return "还没有 TA 的联系方式";
  if (c.blocked) return "你把 TA 拉黑了，先解除拉黑再打";
  return null;
}
function cleanSpoken(t) {
  return t.replace(/\*[^*\n]{0,60}\*/g, "").replace(/[（(][^）)\n]{0,30}[）)]/g, "").replace(/<[^<>\n]{0,30}>/g, "").replace(/\s{2,}/g, " ").trim().slice(0, 200);
}
function userCallLog(a, ctx2, opId, input) {
  if (a.ops[opId]) return { ok: true, eventId: a.ops[opId], duplicate: true };
  if (!a.people[input.with]) return { ok: false, reason: "人物不存在" };
  if (input.ring && a.events.some((e2) => e2.type === "call.log" && e2.payload.ring === input.ring)) return { ok: true, eventId: input.ring, duplicate: true };
  const e = pushEvent(a, ctx2, {
    type: "call.log",
    origin: "user",
    actor: "user",
    payload: {
      caller: input.caller,
      with: input.with,
      kind: input.kind,
      result: input.result,
      secs: Math.round(Math.max(0, input.secs)),
      lines: input.lines.slice(-MAX_LINES).map((l) => ({ who: l.who, text: l.text.slice(0, 300) })),
      ...input.voicemail?.text.trim() ? { voicemail: { who: input.voicemail.who, text: input.voicemail.text.trim().slice(0, 300) } } : {},
      ...input.ring ? { ring: input.ring } : {}
    },
    opId
  });
  const after = cleanSpoken(input.after ?? "");
  const c = a.contacts[input.with];
  if (after && c && !c.blocked && !styleProblem(after, recentTexts(a, ctx2.chat, input.with), "chat")) {
    pushEvent(a, ctx2, { type: "dm.send", origin: "npc_initiative", actor: input.with, payload: { to: "user", text: after } });
  }
  return { ok: true, eventId: e.id, duplicate: false };
}
function applyCall(a, p, ctx2, counts, resolvePerson) {
  const q = p;
  const kind = q.call === "video" ? "video" : "voice";
  if (p.type === "call.log") {
    if (p.origin !== "extracted") return { outcome: "rejected", reason: "通话记录只能来自正文里明确发生的通话" };
    const caller = p.actor === "user" ? "user" : resolvePerson(p.actor);
    const other = p.actor === "user" ? resolvePerson(String(q.with ?? p.to ?? "")) : caller;
    if (!caller || caller === "failed" || !other || other === "failed" || !a.people[other]) return { outcome: "rejected", reason: "通话的人不存在" };
    const e2 = pushEvent(a, ctx2, {
      type: "call.log",
      origin: "extracted",
      actor: "user",
      payload: { caller, with: other, kind, result: q.result === "missed" ? "missed" : "done", secs: 0, lines: [], summary: String(q.summary ?? p.content?.text ?? "").slice(0, 200) }
    });
    return { outcome: "committed", eventId: e2.id };
  }
  if (p.origin === "extracted") return { outcome: "rejected", reason: "正文里已经打过的电话用 call.log 记录，不要再响铃" };
  counts["call.ring"] = (counts["call.ring"] ?? 0) + 1;
  if (counts["call.ring"] > 1) return { outcome: "rejected", reason: "一次只能有一个来电" };
  const pid = resolvePerson(p.actor);
  if (!pid || pid === "failed" || !a.people[pid]) return { outcome: "rejected", reason: "打电话的人不存在" };
  const block = callBlocker(a, pid);
  if (block) return { outcome: "rejected", reason: block };
  const now2 = ctx2.now;
  if (a.events.some((e2) => e2.type === "call.ring" && now2 - e2.createdAt < 10 * 6e4 && isEventEffective(a, e2, ctx2.chat))) return { outcome: "rejected", reason: "刚刚已经有过来电" };
  const open = cleanSpoken(String(p.content?.text ?? ""));
  if (!open) return { outcome: "rejected", reason: "缺少接通后的第一句话" };
  const e = pushEvent(a, ctx2, {
    type: "call.ring",
    origin: "npc_initiative",
    actor: pid,
    payload: { kind, open, voicemail: cleanSpoken(String(q.voicemail ?? "")).slice(0, 200) }
  });
  return { outcome: "committed", eventId: e.id };
}
function fmtSecs(n) {
  const m = Math.floor(n / 60);
  const s = Math.round(n % 60);
  return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}
function describeCall(c, who3) {
  const other = who3(c.with);
  const kind = c.kind === "video" ? "视频" : "语音";
  const dir = c.caller === "user" ? `{{user}} 给 ${other} 打${kind}电话` : `${other} 给 {{user}} 打${kind}电话`;
  if (c.summary) return `${dir}：${c.summary}`;
  const vm = c.voicemail ? `，${c.voicemail.who === "user" ? "{{user}}" : other}留言：“${c.voicemail.text}”` : "";
  switch (c.result) {
    case "missed":
      return `${dir}，${c.caller === "user" ? `${other}没接` : "{{user}} 没接到"}${vm}`;
    case "declined":
      return `${dir}，被${c.caller === "user" ? other : "{{user}}"}挂断了${vm}`;
    case "cancelled":
      return `${dir}，还没接通就挂了`;
    case "unreachable":
      return `${dir}，没打通`;
    default: {
      const tail = c.lines.slice(-8).map((l) => `${l.who === "user" ? "{{user}}" : other}：${l.text}`).join(" / ");
      return `${dir}，通话${c.secs < 60 ? "不到一分钟" : ` ${Math.round(c.secs / 60)} 分钟`}${tail ? `。最后几句：${tail}` : ""}`;
    }
  }
}
var CALL_RULES = `你在“小手机”的电话里扮演一个人物，正在和{{user}}打电话。只输出一个 JSON 对象，不要其他文字。

${SHARED_RULES}

电话里的额外要求：
- 你就是这个人物本人，说的是嘴里说出来的话：口语、简短，会有停顿、重复、没说完的半句，一次说一到三句。不同的人打电话的习惯不同（有人话多，有人只回“嗯”，有人急着挂），按人设来。
- 不写 *动作*、（动作）或旁白。对方听得到的环境声音写在 sound（客观的一句，只写听到的声音，和此刻 TA 所在的地方相符），大多数时候留空。
- 视频通话时，{{user}} 在屏幕上看到的你那边的画面写在 view（客观的一句，只写看得见的，不写内心），画面没变化就留空。不要描写{{user}}的长相和穿着，除非剧情里写过。
- 你只知道自己经历过的和{{user}}在电话里说的；不要借电话突然表白、摊牌或说出剧情里还没揭晓的事。
- 你有自己的生活：在忙、在外面、身边有人、很晚了，都会影响你能聊多久、说话方便不方便。要挂电话时 end 写 true（先自然地说再见或说明要挂了）。`;
function recentDm(a, chat, pid) {
  return a.events.filter((e) => e.type === "dm.send" && !e.payload.group && (e.actor === pid || e.payload.to === pid) && isEventEffective(a, e, chat)).slice(-8).map((e) => `${e.actor === "user" ? "{{user}}" : "TA"}：${String(e.payload.text ?? e.payload.voice ?? "").slice(0, 60)}`).join("\n") || "（最近没聊什么）";
}
function buildCallPrompt(a, chat, input) {
  const p = a.people[input.with];
  const now2 = storyNow(a, chat);
  const busy = now2.source === "real" ? "" : busyLine(a, chat, input.with, now2.minutes);
  const prior = callState(a, chat).calls.filter((c) => c.with === input.with).slice(0, 3);
  const kind = input.kind === "video" ? "视频通话" : "语音电话";
  const task = input.phase === "pickup" ? `任务：{{user}} 正在给你打${kind}，手机在响。按你此刻在做什么、在哪、身边有没有人、和{{user}}的关系、你的性格，决定接不接：
- answer "yes"：接起来，lines 写你接起来说的第一句（可以就是“喂？”，也可以按你的习惯）。
- answer "no"：没接到或者不方便接（没听见、在忙、睡着了、不想接）。
- answer "decline"：看到了，按掉了。可以在 after 里写按掉之后发给{{user}}的一条消息，不写也行。
不要每次都接，也不要无理由地不接。` : `任务：{{user}} 刚在电话里说了最后那句。接着说你的话。`;
  const format = input.phase === "pickup" ? '{"answer":"yes | no | decline","lines":["<接起来说的第一句>"],"sound":"","view":"","after":""}' : '{"lines":["<你说的一到三句>"],"sound":"","view":"","end":false}';
  const user = [
    `【你扮演的人物】
${p ? `${displayName(a, p.id)}：${p.summary}${p.speechStyle ? `｜说话风格：${p.speechStyle}` : ""}${personNotes(p)}` : "（未知）"}`,
    `【现在】
${describeNow(now2)}${busy ? `
你的日程：${busy}` : ""}`,
    `【最近剧情（你只知道自己在场或听说过的部分）】
${input.recentStory.slice(-4).map((m) => `${m.speaker}：${m.text.slice(0, 300)}`).join("\n") || "（无）"}`,
    `【你们最近的聊天】
${recentDm(a, chat, input.with)}`,
    ...prior.length ? [`【之前的通话】
${prior.map((c) => describeCall(c, () => "TA")).join("\n")}`] : [],
    `【这通${kind}】${input.caller === "user" ? "{{user}} 打给你" : "你打给{{user}}"}${input.kind === "video" && input.userCamOff ? "（{{user}} 关了摄像头，你看不到 TA）" : ""}
${input.lines.slice(-24).map((l) => `${l.who === "user" ? "{{user}}" : "你"}：${l.text}`).join("\n") || "（刚接通）"}`,
    task,
    `输出格式：${format}`
  ].join("\n\n");
  const sub = (s) => s.replaceAll("{{user}}", input.names.user).replaceAll("{{char}}", input.names.char);
  return { system: sub(CALL_RULES), user: sub(user) };
}

// src/core/apply.ts
var STYLE_CHECKED = { "dm.send": "chat", "group.send": "chat", "moment.comment": "chat", "moment.post": "post", "sq.post": "post", "sq.dm": "chat", "mail.send": "letter", "call.ring": "chat" };
var MAX_TEXT = 1e3;
var MAX_NAME = 40;
var DEFAULT_LIMITS = { maxMessages: 6, maxNewPeople: 1, maxPosts: 2, maxInteractions: 8, maxNpcTransfer: 1e5 };
function dmConvId(personId) {
  return `dm_${personId}`;
}
function ensureDmConv(a, personId) {
  const id = dmConvId(personId);
  let c = a.convs[id];
  if (!c) {
    c = { id, app: "messages", kind: "dm", personId, readSeq: a.seq, clearedSeq: 0, hidden: false };
    a.convs[id] = c;
  }
  return c;
}
function normalizeForQuote(s) {
  return s.replace(/[\s"'“”‘’「」『』《》:：,，.。!！?？~～…]/g, "").toLowerCase();
}
function pushEvent(a, ctx2, partial) {
  a.seq += 1;
  const e = {
    id: newId("ev"),
    seq: a.seq,
    type: partial.type,
    status: partial.status ?? "committed",
    origin: partial.origin,
    actor: partial.actor,
    payload: partial.payload,
    source: ctx2.source,
    createdAt: ctx2.now,
    ...partial.opId ? { opId: partial.opId } : {},
    ...partial.reason ? { reason: partial.reason } : {}
  };
  if (e.origin === "extracted" && ctx2.source.kind === "reply" && ctx2.source.anchor) e.countedBy = { ...ctx2.source.anchor };
  a.events.push(e);
  if (partial.opId) a.ops[partial.opId] = e.id;
  return e;
}
function applyProposals(a, proposals, ctx2) {
  const results = [];
  const refPeople = /* @__PURE__ */ new Map();
  const failedRefs = /* @__PURE__ */ new Set();
  let messages = 0;
  let newPeople = 0;
  const counters = { messages: () => messages, addMessage: () => void (messages += 1), posts: 0, interactions: 0 };
  const refGroups = /* @__PURE__ */ new Map();
  const evolved = /* @__PURE__ */ new Set();
  const clockDone = { clock: false };
  const readDone = /* @__PURE__ */ new Set();
  const sqBatch = { refAccounts: /* @__PURE__ */ new Map(), counts: {} };
  const resolvePerson = (key) => {
    if (!key) return void 0;
    if (key.startsWith("$")) {
      const r = key.slice(1);
      if (failedRefs.has(r)) return "failed";
      return refPeople.get(r);
    }
    return a.people[key] ? key : void 0;
  };
  proposals.forEach((p, i) => {
    const ref = typeof p.ref === "string" && p.ref ? p.ref : `#${i + 1}`;
    const type = String(p.type ?? "");
    const done = (outcome, extra = {}) => {
      results.push({ ref, type, outcome, ...extra });
      if (outcome === "rejected" || outcome === "needs_info") failedRefs.add(ref);
    };
    const actorId = typeof p.actor === "string" && !p.actor.startsWith("$") ? p.actor : void 0;
    if (actorId && a.people[actorId]?.status && type !== "person.evolve") {
      done("rejected", { reason: `${a.people[actorId].name} ${a.people[actorId].status === "dead" ? "已故" : "已失踪"}，不能在手机上行动` });
      return;
    }
    const targetId = typeof p.to === "string" && !p.to.startsWith("$") ? p.to : void 0;
    if (targetId && a.people[targetId]?.status && (type === "contact.add" || type === "dm.send" || type === "transfer.send")) {
      done("rejected", { reason: `${a.people[targetId].name} 已联系不上` });
      return;
    }
    if (p.origin !== "extracted" && p.actor && p.actor !== "user" && STYLE_CHECKED[type]) {
      const text = String(p.content?.text ?? p.content?.voice ?? "");
      const who3 = resolvePerson(p.actor);
      const id = who3 && who3 !== "failed" ? who3 : p.actor;
      const problem = styleProblem(text, recentTexts(a, ctx2.chat, id), STYLE_CHECKED[type]);
      if (problem) {
        done("rejected", { reason: `风格检查：${problem}` });
        return;
      }
    }
    if (p.kind === "unsure") {
      done("needs_info", { reason: p.missing || "无法确定是新操作还是复述" });
      return;
    }
    switch (type) {
      case "person.create": {
        const name = String(p.person?.name ?? "").trim();
        if (!name || name.length > MAX_NAME) return done("rejected", { reason: "人物名称为空或过长" });
        if (newPeople >= ctx2.limits.maxNewPeople) return done("rejected", { reason: "超过本轮新人物上限" });
        const same2 = Object.values(a.people).find((x) => x.name === name || x.aliases.includes(name));
        if (same2) {
          const ev2 = pushEvent(a, ctx2, {
            type: "person.create",
            origin: p.origin === "extracted" ? "extracted" : "npc_initiative",
            actor: "system",
            payload: { name, summary: String(p.person?.summary ?? ""), possibleSame: same2.id },
            status: "needs_info",
            reason: `已有同名人物「${same2.name}」，需要确认是否同一人`
          });
          return done("needs_info", { eventId: ev2.id, reason: ev2.reason });
        }
        const person = {
          id: newId("p"),
          name,
          aliases: (p.person?.aliases ?? []).filter((s) => typeof s === "string").slice(0, 8),
          source: p.origin === "extracted" ? "story" : "generated",
          summary: String(p.person?.summary ?? "").slice(0, 300),
          anchor: ctx2.source.anchor
        };
        a.people[person.id] = person;
        refPeople.set(ref, person.id);
        newPeople += 1;
        const ev = pushEvent(a, ctx2, {
          type: "person.create",
          origin: p.origin === "extracted" ? "extracted" : "npc_initiative",
          actor: "system",
          payload: { personId: person.id, name }
        });
        return done("committed", { eventId: ev.id });
      }
      case "contact.add": {
        if (p.origin !== "extracted") return done("rejected", { reason: "建立联系必须来自正文中明确发生的事件" });
        const pid = resolvePerson(p.to);
        if (pid === "failed") return done("rejected", { reason: "依赖的提议未通过" });
        if (!pid) return done("rejected", { reason: "人物不存在" });
        if (a.contacts[pid]) return done("noop", { reason: "已经是联系人" });
        const ev = pushEvent(a, ctx2, { type: "contact.add", origin: "extracted", actor: "user", payload: { personId: pid } });
        a.contacts[pid] = { personId: pid, app: "messages", blocked: false, pinned: false, muted: false, addedSeq: ev.seq, eventId: ev.id };
        return done("committed", { eventId: ev.id });
      }
      case "dm.send": {
        if (p.kind === "refers") {
          const target = a.events.find((e) => e.id === p.refers);
          if (target && target.type === "dm.send" && isEventEffective(a, target, ctx2.chat)) {
            return done("referenced", { eventId: target.id });
          }
          return done("needs_info", { reason: "提到了过去发送的消息，但找不到对应记录" });
        }
        const rich = richFromProposal(p.content, ctx2.stickers);
        const text = rich?.text ?? "";
        if (!rich || !text) return done("needs_info", { reason: p.missing || "缺少消息内容" });
        if (text.length > MAX_TEXT) return done("rejected", { reason: `消息超过 ${MAX_TEXT} 字` });
        if (messages >= ctx2.limits.maxMessages) return done("rejected", { reason: "超过本轮消息上限" });
        let personId;
        let actor;
        if (p.actor === "user") {
          if (p.origin !== "extracted") return done("rejected", { reason: "模型不能替玩家主动发消息" });
          const pid = resolvePerson(p.to);
          if (pid === "failed") return done("rejected", { reason: "依赖的提议未通过" });
          if (!pid) return done("needs_info", { reason: p.missing || "不清楚发给谁" });
          personId = pid;
          actor = "user";
          const input = normalizeForQuote(ctx2.userInput ?? "");
          if (!input || !input.includes(normalizeForQuote(text))) {
            const ev2 = pushEvent(a, ctx2, {
              type: "dm.send",
              origin: "extracted",
              actor,
              payload: { to: personId, text },
              status: "needs_info",
              reason: "玩家输入中没有这段原文，请确认要发送的内容"
            });
            return done("needs_info", { eventId: ev2.id, reason: ev2.reason });
          }
        } else {
          const pid = resolvePerson(p.actor);
          if (pid === "failed") return done("rejected", { reason: "依赖的提议未通过" });
          if (!pid) return done("rejected", { reason: "发送者不存在" });
          if (p.to !== void 0 && p.to !== "user") return done("rejected", { reason: "首版只支持人物发给玩家的私聊" });
          personId = pid;
          actor = pid;
        }
        const contact = a.contacts[personId];
        if (!contact) return done("rejected", { reason: "双方还不是联系人" });
        if (contact.blocked) return done("rejected", { reason: "该人物在本 App 中被拉黑" });
        const conv = ensureDmConv(a, personId);
        conv.hidden = false;
        const ev = pushEvent(a, ctx2, {
          type: "dm.send",
          origin: actor === "user" ? "extracted" : p.origin === "extracted" ? "extracted" : "npc_initiative",
          actor,
          payload: { ...actor === "user" ? { to: personId } : { to: "user" }, ...richPayload(rich), ...dmReply(a, p.replyTo, personId) ? { replyTo: p.replyTo } : {} }
        });
        if (actor === "user") conv.readSeq = ev.seq;
        messages += 1;
        return done("committed", { eventId: ev.id });
      }
      case "clock.set": {
        const r = applyClock(a, p, ctx2, clockDone);
        return done(r.outcome, { ...r.eventId ? { eventId: r.eventId } : {}, ...r.reason ? { reason: r.reason } : {} });
      }
      case "calendar.add": {
        const r = applyCalendar(a, p, ctx2, resolvePerson);
        return done(r.outcome, { ...r.eventId ? { eventId: r.eventId } : {}, ...r.reason ? { reason: r.reason } : {} });
      }
      case "dm.read": {
        const pid = resolvePerson(p.actor);
        if (!pid || pid === "failed" || !a.contacts[pid] || a.contacts[pid].blocked) return done("rejected", { reason: "不是可聊天的联系人" });
        if (readDone.has(pid)) return done("noop");
        const st = dmReadState(a, ctx2.chat, pid);
        if (!st.lastMine || st.read) return done("noop", { reason: "没有未读的消息" });
        readDone.add(pid);
        const ev = pushEvent(a, ctx2, { type: "dm.read", origin: "npc_initiative", actor: pid, payload: { to: "user" } });
        return done("committed", { eventId: ev.id });
      }
      case "person.evolve": {
        const r = applyEvolve(a, p, ctx2, resolvePerson, evolved);
        return done(r.outcome, { ...r.eventId ? { eventId: r.eventId } : {}, ...r.reason ? { reason: r.reason } : {} });
      }
      default: {
        if (type === "call.ring" || type === "call.log") {
          const r2 = applyCall(a, p, ctx2, sqBatch.counts, resolvePerson);
          return done(r2.outcome, { ...r2.eventId ? { eventId: r2.eventId } : {}, ...r2.reason ? { reason: r2.reason } : {} });
        }
        if (type === "mail.send") {
          const r2 = applyMail(a, p, ctx2, sqBatch.counts, resolvePerson);
          return done(r2.outcome, { ...r2.eventId ? { eventId: r2.eventId } : {}, ...r2.reason ? { reason: r2.reason } : {} });
        }
        if (type.startsWith("shop.")) {
          const r2 = applyShop(a, p, ctx2, sqBatch.counts, resolvePerson);
          return done(r2.outcome, { ...r2.eventId ? { eventId: r2.eventId } : {}, ...r2.reason ? { reason: r2.reason } : {} });
        }
        if (type.startsWith("sq.")) {
          const r2 = applySquare(a, p, ctx2, sqBatch, ref);
          return done(r2.outcome, { ...r2.eventId ? { eventId: r2.eventId } : {}, ...r2.reason ? { reason: r2.reason } : {} });
        }
        const r = applySocial(a, p, ctx2, counters, resolvePerson, refGroups, ref);
        return done(r.outcome, { ...r.eventId ? { eventId: r.eventId } : {}, ...r.reason ? { reason: r.reason } : {} });
      }
    }
  });
  return results;
}
function dmReply(a, id, personId) {
  if (!id) return false;
  const e = a.events.find((x) => x.id === id);
  return !!e && e.type === "dm.send" && (e.actor === personId || e.payload.to === personId);
}
function sendPayload(text, kind, opts = {}) {
  return {
    text,
    ...kind !== "text" ? { kind } : {},
    ...kind === "voice" ? { duration: voiceSeconds(text) } : {},
    ...kind === "sticker" && opts.sticker ? { sticker: opts.sticker } : {},
    ...kind === "share" && opts.share ? { share: cleanShare(opts.share) } : {},
    ...opts.replyTo ? { replyTo: opts.replyTo } : {}
  };
}
function userSendDm(a, ctx2, opId, personId, rawText, kind = "text", opts = {}) {
  const existing = a.ops[opId];
  if (existing) return { ok: true, eventId: existing, duplicate: true };
  const text = rawText.trim();
  if (!text) return { ok: false, reason: "消息不能为空" };
  if (text.length > MAX_TEXT) return { ok: false, reason: `消息超过 ${MAX_TEXT} 字` };
  if (!a.people[personId]) return { ok: false, reason: "人物不存在" };
  const contact = a.contacts[personId];
  if (!contact) return { ok: false, reason: "对方还不是联系人" };
  if (contact.blocked) return { ok: false, reason: "你已在本 App 中拉黑对方" };
  const conv = ensureDmConv(a, personId);
  conv.hidden = false;
  const ev = pushEvent(a, ctx2, { type: "dm.send", origin: "user", actor: "user", payload: { to: personId, ...sendPayload(text, kind, { ...opts, ...dmReply(a, opts.replyTo, personId) ? {} : { replyTo: void 0 } }) }, opId });
  conv.readSeq = ev.seq;
  return { ok: true, eventId: ev.id, duplicate: false };
}
function userSetBlocked(a, ctx2, opId, personId, blocked) {
  const existing = a.ops[opId];
  if (existing) return { ok: true, eventId: existing, duplicate: true };
  const contact = a.contacts[personId];
  if (!contact) return { ok: false, reason: "对方还不是联系人" };
  if (contact.blocked === blocked) return { ok: false, reason: blocked ? "已经拉黑" : "没有拉黑" };
  contact.blocked = blocked;
  const ev = pushEvent(a, ctx2, {
    type: blocked ? "contact.block" : "contact.unblock",
    origin: "user",
    actor: "user",
    payload: { personId, app: "messages" },
    opId
  });
  return { ok: true, eventId: ev.id, duplicate: false };
}
function userAddContact(a, ctx2, opId, personId) {
  const existing = a.ops[opId];
  if (existing) return { ok: true, eventId: existing, duplicate: true };
  if (!a.people[personId]) return { ok: false, reason: "人物不存在" };
  if (a.contacts[personId]) return { ok: false, reason: "已经是联系人" };
  if (a.people[personId].status) return { ok: false, reason: a.people[personId].status === "dead" ? "这个人已经不在了" : "这个人已经联系不上了" };
  const ev = pushEvent(a, ctx2, { type: "contact.add", origin: "user", actor: "user", payload: { personId }, opId });
  a.contacts[personId] = { personId, app: "messages", blocked: false, pinned: false, muted: false, addedSeq: ev.seq, eventId: ev.id };
  return { ok: true, eventId: ev.id, duplicate: false };
}
function userCreatePerson(a, input) {
  const name = input.name.trim();
  if (!name || name.length > MAX_NAME) return "名称为空或过长";
  const person = {
    id: newId("p"),
    name,
    aliases: (input.aliases ?? []).map((s) => s.trim()).filter(Boolean).slice(0, 8),
    source: input.source ?? "manual",
    summary: input.summary.trim().slice(0, 300),
    ...input.signature?.trim() ? { signature: input.signature.trim().slice(0, 60) } : {},
    ...input.status ? { status: input.status } : {},
    ...input.speechStyle ? { speechStyle: input.speechStyle.trim().slice(0, 300) } : {},
    anchor: null
  };
  a.people[person.id] = person;
  return person;
}
function userDeleteMessage(a, eventId) {
  const e = a.events.find((x) => x.id === eventId);
  if (!e || a.deletedEvents.includes(eventId)) return false;
  const own = e.actor === "user" && (e.type === "moment.post" || e.type === "moment.comment" || e.type === "sq.post");
  if (!own && !["dm.send", "group.send", "transfer.send", "redpacket.send", "pat"].includes(e.type)) return false;
  a.deletedEvents.push(eventId);
  return true;
}
function userDeleteConversation(a, convId) {
  const c = a.convs[convId];
  if (!c) return false;
  c.hidden = true;
  c.clearedSeq = a.seq;
  c.readSeq = Math.max(c.readSeq, a.seq);
  return true;
}
function userRevokeEvents(a, chat, eventIds, opts = {}) {
  const revoked = [];
  const needsRollback = [];
  for (const id of eventIds) {
    const e = a.events.find((x) => x.id === id);
    if (!e || a.revokedEvents.includes(id)) continue;
    if (e.countedBy && isAnchorActiveSafe(e, chat)) {
      needsRollback.push(id);
      if (!opts.force) continue;
    }
    a.revokedEvents.push(id);
    revoked.push(id);
  }
  return { revoked, needsRollback };
}
function isAnchorActiveSafe(e, chat) {
  const c = e.countedBy;
  if (!c) return false;
  const m = chat.messages.find((x) => x.mid === c.mid);
  return !!m && (c.swipe === void 0 || c.swipe === m.swipe);
}
function markConvRead(a, convId) {
  const c = a.convs[convId];
  if (!c || c.readSeq >= a.seq) return false;
  c.readSeq = a.seq;
  return true;
}
function userConfirmPending(a, eventId, text, chat) {
  const e = a.events.find((x) => x.id === eventId);
  if (!e || e.type !== "dm.send" && e.type !== "group.send" || e.status !== "needs_info" || e.actor !== "user") return { ok: false, reason: "这条消息不需要确认" };
  if (e.type === "group.send") {
    const finalText2 = (text ?? String(e.payload.text ?? "")).trim();
    if (!finalText2 || finalText2.length > MAX_TEXT) return { ok: false, reason: "消息内容无效" };
    const g = chat ? groupStates(a, chat).get(String(e.payload.group)) : void 0;
    const inGroup = !!g?.userIn;
    if (!inGroup) return { ok: false, reason: "你已不在这个群里" };
    e.payload = { ...e.payload, text: finalText2 };
    e.status = "committed";
    delete e.reason;
    return { ok: true, eventId: e.id, duplicate: false };
  }
  const personId = String(e.payload.to);
  const contact = a.contacts[personId];
  if (!contact) return { ok: false, reason: "对方还不是联系人" };
  if (contact.blocked) return { ok: false, reason: "你已在本 App 中拉黑对方" };
  const finalText = (text ?? String(e.payload.text ?? "")).trim();
  if (!finalText || finalText.length > MAX_TEXT) return { ok: false, reason: "消息内容无效" };
  e.payload = { ...e.payload, text: finalText };
  e.status = "committed";
  delete e.reason;
  const conv = ensureDmConv(a, personId);
  conv.hidden = false;
  conv.readSeq = Math.max(conv.readSeq, e.seq);
  return { ok: true, eventId: e.id, duplicate: false };
}
function userDiscardPending(a, eventId) {
  const e = a.events.find((x) => x.id === eventId);
  if (!e || e.status !== "needs_info") return false;
  e.status = "cancelled";
  return true;
}
function ensureCharacterPerson(a, name, summary) {
  const found = Object.values(a.people).find((p) => p.source === "character" && p.name === name);
  if (found) return found;
  const person = { id: newId("p"), name, aliases: [], source: "character", summary: summary.slice(0, 300), anchor: null };
  a.people[person.id] = person;
  return person;
}
function userUpdatePerson(a, personId, patch) {
  const p = a.people[personId];
  if (!p) return false;
  if (patch.name !== void 0 && patch.name.trim() && patch.name.trim().length <= MAX_NAME && patch.name.trim() !== p.name) {
    if (!p.aliases.includes(p.name)) p.aliases = [...p.aliases, p.name].slice(-8);
    p.name = patch.name.trim();
  }
  if (patch.status !== void 0) {
    if (patch.status) p.status = patch.status;
    else delete p.status;
  }
  if (patch.birthday !== void 0) {
    const b = patch.birthday.trim();
    if (/^\d{2}-\d{2}$/.test(b)) p.birthday = b;
    else if (!b) delete p.birthday;
  }
  if (patch.signature !== void 0) p.signature = patch.signature.trim().slice(0, 60);
  if (patch.avatar !== void 0) {
    if (patch.avatar) p.avatar = patch.avatar;
    else delete p.avatar;
  }
  if (patch.summary !== void 0) p.summary = patch.summary.trim().slice(0, 300);
  if (patch.speechStyle !== void 0) p.speechStyle = patch.speechStyle.trim().slice(0, 300);
  const c = a.contacts[personId];
  if (c) {
    if (patch.remark !== void 0) c.remark = patch.remark.trim().slice(0, 40);
    if (patch.pinned !== void 0) c.pinned = patch.pinned;
    if (patch.muted !== void 0) c.muted = patch.muted;
  }
  return true;
}
function userDeletePerson(a, personId, mode) {
  if (!a.people[personId]) return false;
  delete a.contacts[personId];
  const conv = a.convs[dmConvId(personId)];
  if (conv) userDeleteConversation(a, conv.id);
  if (mode === "all") delete a.people[personId];
  return true;
}

// src/core/persona.ts
var MAX_PERSONA = 300;
var MAX_STYLE = 120;
function evolveEvents(a, chat, personId) {
  return a.events.filter((e) => e.type === "person.evolve" && (!personId || e.payload.person === personId) && isEventEffective(a, e, chat));
}
function personaOf(a, chat, personId) {
  const p = a.people[personId];
  let cur2 = { summary: p?.summary ?? "", speechStyle: p?.speechStyle ?? "" };
  for (const e of evolveEvents(a, chat, personId)) {
    cur2 = {
      summary: typeof e.payload.summary === "string" ? e.payload.summary : cur2.summary,
      speechStyle: typeof e.payload.speechStyle === "string" ? e.payload.speechStyle : cur2.speechStyle
    };
  }
  return cur2;
}
function applyPersonas(a, chat) {
  const evs = evolveEvents(a, chat);
  if (!evs.length) return a;
  const people = { ...a.people };
  for (const id of new Set(evs.map((e) => String(e.payload.person)))) {
    const p = people[id];
    if (!p) continue;
    const cur2 = personaOf(a, chat, id);
    people[id] = { ...p, summary: cur2.summary, ...cur2.speechStyle ? { speechStyle: cur2.speechStyle } : {} };
  }
  return { ...a, people };
}
function personaHistory(a, chat, personId) {
  return evolveEvents(a, chat, personId).map((e) => {
    const before = e.payload.before ?? { summary: "", speechStyle: "" };
    return {
      eventId: e.id,
      seq: e.seq,
      origin: e.origin,
      basis: String(e.payload.basis ?? ""),
      before,
      after: { summary: typeof e.payload.summary === "string" ? e.payload.summary : before.summary, speechStyle: typeof e.payload.speechStyle === "string" ? e.payload.speechStyle : before.speechStyle },
      anchored: !!e.source.anchor
    };
  }).reverse();
}
function userEditPersona(a, ctx2, opId, personId, next) {
  if (a.ops[opId]) return { ok: true, eventId: a.ops[opId], duplicate: true };
  if (!a.people[personId]) return { ok: false, reason: "人物不存在" };
  const before = personaOf(a, ctx2.chat, personId);
  const summary = next.summary === void 0 ? before.summary : next.summary.trim().slice(0, MAX_PERSONA);
  const speechStyle = next.speechStyle === void 0 ? before.speechStyle : next.speechStyle.trim().slice(0, MAX_STYLE);
  if (summary === before.summary && speechStyle === before.speechStyle) return { ok: false, reason: "没有变化" };
  const e = pushEvent(a, { ...ctx2, source: { ...ctx2.source, anchor: null } }, { type: "person.evolve", origin: "user", actor: "user", payload: { person: personId, summary, speechStyle, before, basis: "手动修改" }, opId });
  return { ok: true, eventId: e.id, duplicate: false };
}
function applyEvolve(a, p, ctx2, resolvePerson, done) {
  const pid = resolvePerson(p.actor ?? p.to);
  if (!pid || pid === "failed") return { outcome: "rejected", reason: "人物不存在" };
  if (done.has(pid)) return { outcome: "rejected", reason: "同一批里已经更新过这个人" };
  if (done.size >= 2) return { outcome: "rejected", reason: "超过本轮人设变化上限" };
  const basis = String(p.basis ?? "").trim();
  if (!basis) return { outcome: "rejected", reason: "人设变化需要写明剧情依据" };
  const before = personaOf(a, ctx2.chat, pid);
  const s = p.person?.summary;
  const st = p.person?.speechStyle;
  const summary = typeof s === "string" && s.trim() ? s.trim().slice(0, MAX_PERSONA) : before.summary;
  const speechStyle = typeof st === "string" && st.trim() ? st.trim().slice(0, MAX_STYLE) : before.speechStyle;
  if (summary === before.summary && speechStyle === before.speechStyle) return { outcome: "noop", reason: "人设没有变化" };
  done.add(pid);
  const e = pushEvent(a, ctx2, { type: "person.evolve", origin: p.origin === "extracted" ? "extracted" : "npc_initiative", actor: pid, payload: { person: pid, summary, speechStyle, before, basis: basis.slice(0, 120) } });
  return { outcome: "committed", eventId: e.id };
}

// src/core/archive.ts
function newId(prefix) {
  const rand = globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}_${rand.replace(/-/g, "").slice(0, 16)}`;
}
function createArchive(integrity2) {
  return {
    v: ARCHIVE_VERSION,
    archiveId: newId("arc"),
    boundIntegrity: integrity2,
    lineage: [],
    epoch: 1,
    rev: 0,
    seq: 0,
    people: {},
    contacts: {},
    convs: {},
    events: [],
    deletedEvents: [],
    revokedEvents: [],
    ops: {}
  };
}
function cloneArchive(a) {
  return structuredClone(a);
}
function anchorKey(a) {
  return a.swipe === void 0 ? a.mid : `${a.mid}#${a.swipe}`;
}
function isAnchorActive(anchor, chat) {
  if (!anchor) return true;
  const msg = chat.messages.find((m) => m.mid === anchor.mid);
  if (!msg) return false;
  return anchor.swipe === void 0 || anchor.swipe === msg.swipe;
}
function isEventEffective(a, e, chat) {
  return e.status === "committed" && !a.revokedEvents.includes(e.id) && isAnchorActive(e.source.anchor, chat);
}
function isCounted(e, chat) {
  return !!e.countedBy && isAnchorActive(e.countedBy, chat);
}
function loadArchive(raw, integrity2) {
  if (raw === void 0 || raw === null) return { kind: "fresh", archive: createArchive(integrity2) };
  if (typeof raw !== "object") return { kind: "unsupported", reason: "存档格式无法识别" };
  const a = raw;
  if (typeof a.v !== "number" || a.v > ARCHIVE_VERSION) {
    return { kind: "unsupported", reason: `存档版本 ${String(a.v)} 高于插件支持的版本 ${ARCHIVE_VERSION}，请更新插件` };
  }
  const migrated = migrate(cloneArchive(a));
  if (migrated.boundIntegrity === integrity2) return { kind: "same", archive: migrated };
  if (!migrated.boundIntegrity && integrity2) {
    migrated.boundIntegrity = integrity2;
    return { kind: "same", archive: migrated };
  }
  const forked = cloneArchive(migrated);
  forked.lineage = [...migrated.lineage, { parentArchiveId: migrated.archiveId, forkedAt: Date.now() }];
  forked.archiveId = newId("arc");
  forked.boundIntegrity = integrity2;
  forked.epoch = migrated.epoch + 1;
  return { kind: "forked", archive: forked };
}
function migrate(a) {
  a.deletedEvents ??= [];
  a.revokedEvents ??= [];
  a.ops ??= {};
  a.lineage ??= [];
  return a;
}
function inactiveKeys(a, chat) {
  const people = Object.values(a.people).filter((p) => !isAnchorActive(p.anchor, chat)).map((p) => p.id);
  const byId = new Map(a.events.map((e) => [e.id, e]));
  const contacts = Object.values(a.contacts).filter((c) => {
    if (people.includes(c.personId)) return true;
    if (!c.eventId) return false;
    const e = byId.get(c.eventId);
    return !e || !isEventEffective(a, e, chat);
  }).map((c) => c.personId);
  return { people, contacts };
}
function projectArchive(a, chat) {
  const off = inactiveKeys(a, chat);
  if (!off.people.length && !off.contacts.length) return applyPersonas(a, chat);
  const people = { ...a.people };
  const contacts = { ...a.contacts };
  for (const k of off.people) delete people[k];
  for (const k of off.contacts) delete contacts[k];
  return applyPersonas({ ...a, people, contacts }, chat);
}
function hideInactive(a, chat) {
  const off = inactiveKeys(a, chat);
  const hidden = { people: {}, contacts: {} };
  for (const k of off.people) {
    hidden.people[k] = a.people[k];
    delete a.people[k];
  }
  for (const k of off.contacts) {
    hidden.contacts[k] = a.contacts[k];
    delete a.contacts[k];
  }
  return hidden;
}
function restoreHidden(a, hidden) {
  for (const [k, v] of Object.entries(hidden.people)) if (!a.people[k]) a.people[k] = v;
  for (const [k, v] of Object.entries(hidden.contacts)) if (!a.contacts[k]) a.contacts[k] = v;
}

// src/core/storytext.ts
var DROP_TAGS = ["think", "thinking", "foundation", "ecot", "cot", "analysis", "reasoning", "branches", "options", "seeds", "secrets", "secret", "snow", "ccd", "littletheatre", "bbs", "prologue", "ws_prologue", "updatevariable", "update_variable", "tableedit", "psycho", "details", "meow_fm", "statusblock", "status_bar"];
var DROP_NAME = /status|statusbar|hud|calendar|galstatus|activeworld|todo|panel|状态/i;
function tagBlocks(text) {
  const out = [];
  const re = /<([A-Za-z_][\w-]*)(?:\s[^>]*)?>([\s\S]*?)<\/\1\s*>/g;
  let m;
  while (m = re.exec(text)) out.push({ name: m[1].toLowerCase(), inner: m[2], whole: m[0] });
  return out;
}
function storyMeta(raw) {
  const meta = {};
  const pick = (re) => re.exec(raw)?.[1]?.trim();
  meta.time = pick(/\[\s*(?:Time|时间|Date|日期)\s*\|\s*([^\]\n]+?)\s*\]/i) ?? pick(/\[\s*Current\s*\|\s*([^\]\n]+?)\s*\]/i) ?? pick(/^\s*(?:time|时间)\s*[:：=]\s*(.+)$/im) ?? void 0;
  if (meta.time) meta.time = meta.time.replace(/☆/g, " ").replace(/\s*\|\s*/g, " ");
  meta.place = pick(/\[\s*(?:Location|地点|位置|场景)\s*\|\s*([^\]\n]+?)\s*\]/i) ?? pick(/^\s*(?:scene|location|地点|场景)\s*[:：=]\s*(.+)$/im) ?? void 0;
  const fm = /<meow_FM>([\s\S]*?)<\/meow_FM>/i.exec(raw)?.[1];
  const plot = fm && /plot\s*[:：]\s*([\s\S]*?)(?=\n\s*(?:echo|seeds|serial|time|scene)\s*[:：]|$)/i.exec(fm)?.[1]?.trim();
  if (plot) meta.summary = plot.slice(0, 600);
  for (const k of Object.keys(meta)) if (!meta[k]) delete meta[k];
  return meta;
}
function cleanStory(raw) {
  let t = String(raw ?? "");
  t = t.replace(/<(think|thinking|foundation|ecot)>[\s\S]*?<\/\1>/gi, "");
  if (!/<(think|thinking|foundation|ecot)\b/i.test(t)) t = t.replace(/^[\s\S]*?<\/(think|thinking|foundation|ecot)>/i, "");
  const content = [...t.matchAll(/<content>([\s\S]*?)(?:<\/content>|$)/gi)].map((m) => m[1]).join("\n");
  if (content.trim()) t = content;
  t = t.replace(/<!--[\s\S]*?-->/g, "");
  for (const b of tagBlocks(t)) if (DROP_TAGS.includes(b.name) || DROP_NAME.test(b.name)) t = t.replace(b.whole, "");
  t = t.replace(/<(think|thinking|foundation)>[\s\S]*$/i, "");
  t = t.replace(/```(?:html)?[\s\S]*?```/gi, (s) => /<\/?(div|style|html|body|script)/i.test(s) ? "" : s);
  t = t.replace(/<\/?(?:content|span|p|br|b|i|em|strong|font|center)[^>]*>/gi, "");
  return t.replace(/\n{3,}/g, "\n\n").trim();
}
function chatLines(raw) {
  const out = [];
  const TYPES3 = /^(text|voice|image|sticker|transfer|redpacket|call|location|file|system|typing|文字|语音|图片|表情|转账|红包|通话|位置)$/i;
  for (const line of String(raw ?? "").split("\n")) {
    const m = /^\s*\[([^\[\]\n]+)\]\s*$/.exec(line);
    if (!m) continue;
    const f = m[1].split("|").map((x) => x.trim());
    if (f.length < 3 || !TYPES3.test(f[0])) continue;
    const time = f.length >= 5 && /^\d{1,2}:\d{2}$/.test(f.at(-1)) ? f.pop() : "";
    out.push({ type: f[0].toLowerCase(), from: f[1] ?? "", to: f[2] ?? "", content: f[3] ?? "", extra: f.slice(4).join("|"), time });
  }
  return out;
}

// src/core/storychat.ts
function chatLineProposals(a, chat, lines, names2) {
  const norm = (s) => s.trim().toLowerCase();
  const isUser = (n) => ["{{user}}", "我", "user", norm(names2.user)].includes(norm(n));
  const person = (n) => {
    const k = norm(n === "{{char}}" ? names2.char : n);
    if (!k) return void 0;
    for (const p of Object.values(a.people)) {
      if (p.status) continue;
      if (norm(p.name) === k || p.aliases.some((x) => norm(x) === k) || norm(a.contacts[p.id]?.remark ?? "") === k) return p.id;
    }
    if (k === norm(names2.char)) return Object.values(a.people).find((p) => norm(p.name) === norm(names2.char))?.id;
    return void 0;
  };
  const groups = [...groupStates(a, chat).values()];
  const group = (n) => groups.find((g) => norm(g.name) === norm(n) && g.userIn)?.id;
  const seen = new Set(
    a.events.filter((e) => (e.type === "dm.send" || e.type === "group.send") && isEventEffective(a, e, chat)).slice(-80).map((e) => `${e.actor}|${String(e.payload.text ?? "").trim()}`)
  );
  const out = [];
  for (const l of lines) {
    if (l.type === "typing" || l.type === "system" || !l.content.trim()) continue;
    const fromUser = isUser(l.from);
    const from = fromUser ? "user" : person(l.from);
    const g = group(l.to);
    const to = isUser(l.to) ? "user" : g ? void 0 : person(l.to);
    if (!from || !to && !g || from !== "user" && to !== "user" && !g || from === "user" && to === "user") continue;
    const text = l.content.trim();
    if (l.type === "call" || l.type === "通话") {
      const other = from === "user" ? to : from;
      if (!other || other === "user") continue;
      out.push({ type: "call.log", origin: "extracted", actor: from, with: other, call: /视频/.test(l.extra) ? "video" : "voice", result: /未接|没接|拒/.test(text) ? "missed" : "done", summary: `${text}${l.extra ? `（${l.extra}）` : ""}` });
      continue;
    }
    if (l.type === "transfer" || l.type === "转账") {
      const amount = Number(text.replace(/[^\d.]/g, ""));
      if (!amount || g) continue;
      out.push({ type: "transfer.send", origin: "extracted", actor: from, to, amount, note: l.extra.slice(0, 20), basis: "正文里的转账" });
      continue;
    }
    if (l.type === "redpacket" || l.type === "红包") continue;
    const key = `${from}|${text}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const content = l.type === "voice" || l.type === "语音" ? { voice: text } : l.type === "image" || l.type === "图片" ? { image: text } : l.type === "sticker" || l.type === "表情" ? { sticker: text } : l.type === "location" || l.type === "位置" ? { location: text } : l.type === "file" ? { text: `[文件] ${text}` } : { text };
    const quote = from === "user" ? { quote: true } : {};
    if (g) out.push({ type: "group.send", kind: "new", origin: "extracted", group: g, actor: from, content: { ...content, ...quote } });
    else out.push({ type: "dm.send", kind: "new", origin: "extracted", actor: from, to, content: { ...content, ...quote } });
  }
  return out.slice(0, 30);
}

// src/core/protocol.ts
var TAG = "stphone_update";
var MAX_PROPOSALS = 60;
function parseUpdate(text) {
  const re = new RegExp(`<${TAG}>([\\s\\S]*?)</${TAG}>`, "g");
  let last;
  for (const m of text.matchAll(re)) last = m[1];
  if (last === void 0) return { ok: false, error: "没有找到完整的 <stphone_update> 块" };
  let body = last.trim();
  const fence = body.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/);
  if (fence?.[1] !== void 0) body = fence[1];
  let json;
  try {
    json = JSON.parse(body);
  } catch (e) {
    return { ok: false, error: `JSON 解析失败：${e.message}` };
  }
  if (!json || typeof json !== "object") return { ok: false, error: "顶层不是对象" };
  const obj = json;
  if (obj.v !== PROTOCOL_VERSION) return { ok: false, error: `协议版本应为 ${PROTOCOL_VERSION}` };
  if (!Array.isArray(obj.proposals)) return { ok: false, error: "proposals 不是数组" };
  if (obj.proposals.length > MAX_PROPOSALS) return { ok: false, error: `提议数量超过上限 ${MAX_PROPOSALS}` };
  const proposals = obj.proposals.filter((p) => !!p && typeof p === "object");
  return { ok: true, data: { v: PROTOCOL_VERSION, proposals } };
}
function repairInstruction(error) {
  return `上一次输出无法解析（${error}）。请只输出一个 <${TAG}> 块，内容为合法 JSON，格式与要求一致；没有内容时输出 {"v":${PROTOCOL_VERSION},"proposals":[]}。`;
}

// src/core/store.ts
var CommitError = class extends Error {
};
var Store = class {
  constructor(chatKey2, initial, persister, chat) {
    this.chatKey = chatKey2;
    this.persister = persister;
    this.chat = chat;
    this.current = initial;
  }
  chatKey;
  persister;
  chat;
  current;
  chain = Promise.resolve();
  listeners = /* @__PURE__ */ new Set();
  disposed = false;
  get state() {
    return this.current;
  }
  ticket() {
    return { chatKey: this.chatKey, archiveId: this.current.archiveId, epoch: this.current.epoch, rev: this.current.rev };
  }
  /** 凭证所属的聊天、存档、运行代次仍然是当前的。rev 可以已前进（之后有别的提交），由提交时重新校验处理。 */
  isCurrent(t) {
    return !this.disposed && t.chatKey === this.chatKey && t.archiveId === this.current.archiveId && t.epoch === this.current.epoch;
  }
  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  dispose() {
    this.disposed = true;
    this.listeners.clear();
  }
  /**
   * 串行提交。mutate 在副本上修改并返回结果；返回 { changed: false } 时不写盘。
   * ticket 给出时，若已过期则拒绝（迟到结果不写入）。
   */
  commit(mutate, ticket, opts) {
    const run = async () => {
      if (this.disposed) throw new CommitError("聊天已切换，提交取消");
      if (ticket && !this.isCurrent(ticket)) throw new CommitError("结果已过期（聊天、分支或存档已变化），已丢弃");
      const draft = cloneArchive(this.current);
      const hidden = this.chat ? hideInactive(draft, this.chat()) : null;
      const { changed, value } = mutate(draft);
      if (hidden) restoreHidden(draft, hidden);
      if (!changed) return value;
      draft.rev = this.current.rev + 1;
      await this.persister.save(draft, opts);
      if (this.disposed) throw new CommitError("聊天已切换，提交取消");
      this.current = draft;
      for (const fn of this.listeners) {
        try {
          fn(this.current);
        } catch (e) {
          console.error("[stphone] listener error", e);
        }
      }
      return value;
    };
    const p = this.chain.then(run, run);
    this.chain = p.catch(() => void 0);
    return p;
  }
};

// src/core/coordinator.ts
var Coordinator = class _Coordinator {
  constructor(store, gen, chat, opts = {}) {
    this.store = store;
    this.gen = gen;
    this.chat = chat;
    this.limits = opts.limits ?? DEFAULT_LIMITS;
    this.repairAttempts = opts.repairAttempts ?? 1;
    this.cooldown = opts.refreshCooldownMs ?? 15e3;
    this.now = opts.now ?? Date.now;
    this.stickers = opts.stickers ?? (() => []);
  }
  store;
  gen;
  chat;
  inflight = /* @__PURE__ */ new Map();
  queue = Promise.resolve();
  lastRefresh = /* @__PURE__ */ new Map();
  limits;
  repairAttempts;
  cooldown;
  now;
  stickers;
  busy = 0;
  onBusyChange;
  static scopeOf(input) {
    return input.scopePersonId ?? input.scopeGroupId ?? (input.scopeMoments ? "moments" : "*");
  }
  static jobKey(spec) {
    if (spec.key) return spec.key;
    const scope = _Coordinator.scopeOf(spec.input);
    if (spec.input.mode === "reply" && spec.source.anchor) return `reply:${anchorKey(spec.source.anchor)}`;
    return `${spec.input.mode}:${scope}`;
  }
  /** 刷新冷却剩余毫秒；0 表示可以刷新。 */
  refreshWait(scope = "*") {
    const last = this.lastRefresh.get(scope) ?? 0;
    return Math.max(0, last + this.cooldown - this.now());
  }
  submit(spec) {
    const key = _Coordinator.jobKey(spec);
    const existing = this.inflight.get(key);
    if (existing) return existing;
    if (spec.input.mode === "refresh") {
      const scope = _Coordinator.scopeOf(spec.input);
      const wait = this.refreshWait(scope);
      if (wait > 0) return Promise.resolve({ status: "failed", error: `刷新冷却中，还需 ${Math.ceil(wait / 1e3)} 秒` });
      this.lastRefresh.set(scope, this.now());
    }
    const p = this.queue.then(() => this.run(spec));
    this.queue = p.catch(() => void 0);
    this.inflight.set(key, p);
    this.setBusy(1);
    void p.finally(() => {
      this.inflight.delete(key);
      this.setBusy(-1);
    });
    return p;
  }
  setBusy(d) {
    this.busy += d;
    this.onBusyChange?.(this.busy);
  }
  async run(spec) {
    const ticket = this.store.ticket();
    const prompt = spec.prompt ? spec.prompt(projectArchive(this.store.state, this.chat()), this.chat()) : buildUpdatePrompt(projectArchive(this.store.state, this.chat()), this.chat(), { ...spec.input, stickers: spec.input.stickers ?? [...new Set(this.stickers().map((s) => s.meaning))] });
    let raw;
    try {
      raw = await this.gen.generate({ ...prompt, feature: spec.feature ?? "update" });
    } catch (e) {
      return { status: "failed", error: `请求失败：${e.message || "已中止"}` };
    }
    let parsed = parseUpdate(raw);
    for (let i = 0; !parsed.ok && i < this.repairAttempts; i++) {
      try {
        raw = await this.gen.generate({ system: prompt.system, user: `${prompt.user}

${repairInstruction(parsed.error)}`, feature: spec.feature ?? "update" });
      } catch (e) {
        return { status: "failed", error: `修复请求失败：${e.message || "已中止"}` };
      }
      parsed = parseUpdate(raw);
    }
    if (!parsed.ok) return { status: "failed", error: parsed.error };
    if (!parsed.data.proposals.length) return { status: "empty" };
    try {
      const results = await this.store.commit((draft) => {
        const r = applyProposals(draft, parsed.data.proposals, {
          chat: this.chat(),
          source: spec.source,
          ...spec.input.userInput !== void 0 ? { userInput: spec.input.userInput } : {},
          limits: this.limits,
          now: this.now(),
          stickers: this.stickers()
        });
        const changed = r.some((x) => x.outcome === "committed" || x.outcome === "needs_info");
        return { changed, value: r };
      }, ticket);
      return { status: "done", results };
    } catch (e) {
      if (e instanceof CommitError) return { status: "stale", error: e.message };
      return { status: "failed", error: `保存失败：${e.message}` };
    }
  }
};

// src/settings.ts
var CASE_CHARACTERS = [
  { value: "none", label: "无", ears: "none" },
  { value: "dog", label: "垂耳小狗", ears: "dog" },
  { value: "bear", label: "小熊", ears: "bear" },
  { value: "bunny", label: "兔子", ears: "bunny" },
  { value: "cat", label: "小猫", ears: "cat" },
  { value: "panda", label: "熊猫", ears: "bear" },
  { value: "frog", label: "青蛙", ears: "frog" },
  { value: "sheep", label: "小羊", ears: "sheep" }
];
var FONTS = [
  { label: "系统默认", value: '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif' },
  { label: "苹方", value: '"PingFang SC", -apple-system, sans-serif' },
  { label: "微软雅黑", value: '"Microsoft YaHei", sans-serif' },
  { label: "思源黑体", value: '"Source Han Sans SC", "Noto Sans SC", sans-serif' },
  { label: "思源宋体", value: '"Source Han Serif SC", "Noto Serif SC", serif' },
  { label: "宋体", value: 'SimSun, "Songti SC", serif' },
  { label: "楷体", value: 'KaiTi, "Kaiti SC", STKaiti, serif' },
  { label: "仿宋", value: "FangSong, STFangsong, serif" },
  { label: "圆体", value: '"Yuanti SC", "YouYuan", sans-serif' }
];
var WALLPAPERS = [
  { label: "白瓷", value: "radial-gradient(120% 80% at 15% 0%, #ffffff 0%, #f4f1eb 45%, #e6e0d5 100%)" },
  { label: "宣纸", value: "radial-gradient(100% 70% at 80% 10%, #fbf8f2 0%, #efe9dd 60%, #e2d9c8 100%)" },
  { label: "雾灰", value: "linear-gradient(170deg, #eceeef 0%, #d9dcdf 55%, #c7ccd1 100%)" },
  { label: "莫兰迪", value: "linear-gradient(165deg, #dcd2c8 0%, #c5cbc1 52%, #a9b4be 100%)" },
  { label: "豆沙", value: "linear-gradient(165deg, #e6d3cc 0%, #cdb4ad 55%, #b3a1a6 100%)" },
  { label: "青瓷", value: "linear-gradient(165deg, #e3ebe5 0%, #c3d3cb 55%, #9fb5ae 100%)" },
  { label: "暮山", value: "linear-gradient(170deg, #b9bfc9 0%, #8e95a3 55%, #5f6675 100%)" },
  { label: "黑金", value: "radial-gradient(90% 60% at 75% 8%, #2c251a 0%, #141314 55%, #0a0a0b 100%)" },
  { label: "夜航", value: "radial-gradient(100% 70% at 20% 0%, #1d2633 0%, #11151c 60%, #08090c 100%)" },
  { label: "奶油", value: "radial-gradient(110% 80% at 20% 0%, #fffaf0 0%, #fbefd9 55%, #f3e0c2 100%)" },
  { label: "樱花", value: "radial-gradient(110% 80% at 80% 0%, #fff4f6 0%, #fbdfe6 55%, #f1c3d0 100%)" },
  { label: "薄荷", value: "linear-gradient(165deg, #f1fbf6 0%, #d6f0e3 55%, #b5e0cc 100%)" },
  { label: "雾蓝", value: "linear-gradient(170deg, #eef3fa 0%, #d5e0ee 55%, #b6c6dc 100%)" },
  { label: "胶片", value: "linear-gradient(170deg, #efe3cf 0%, #d9c4a3 55%, #b79a73 100%)" },
  { label: "水墨", value: "radial-gradient(120% 90% at 70% 10%, #fbfaf7 0%, #ecebe6 50%, #d3d2cc 100%)" },
  { label: "霓虹", value: "radial-gradient(90% 70% at 80% 0%, #3a1a5c 0%, #160d2b 55%, #07060f 100%)" },
  { label: "星空", value: "radial-gradient(120% 80% at 30% 0%, #23305c 0%, #121a36 55%, #070a17 100%)" }
];
var PATTERNS = [
  { id: "none", label: "无", image: "none", size: "auto" },
  { id: "dots", label: "波点", image: "radial-gradient(C 1.6px, transparent 2px)", size: "16px 16px" },
  { id: "grid", label: "方格", image: "linear-gradient(C 1px, transparent 1px), linear-gradient(90deg, C 1px, transparent 1px)", size: "18px 18px" },
  { id: "gingham", label: "格纹布", image: "repeating-linear-gradient(0deg, C 0 7px, transparent 7px 14px), repeating-linear-gradient(90deg, C 0 7px, transparent 7px 14px)", size: "auto" },
  { id: "stripe", label: "斜条纹", image: "repeating-linear-gradient(45deg, C 0 5px, transparent 5px 14px)", size: "auto" },
  { id: "check", label: "棋盘格", image: "conic-gradient(C 25%, transparent 0 50%, C 0 75%, transparent 0)", size: "22px 22px" },
  { id: "floral", label: "碎花", image: "radial-gradient(circle at 20% 25%, C 2.4px, transparent 3px), radial-gradient(circle at 26% 31%, C 1.6px, transparent 2px), radial-gradient(circle at 14% 31%, C 1.6px, transparent 2px), radial-gradient(circle at 70% 70%, C 2.4px, transparent 3px), radial-gradient(circle at 76% 76%, C 1.6px, transparent 2px), radial-gradient(circle at 64% 76%, C 1.6px, transparent 2px)", size: "42px 42px" },
  { id: "wave", label: "波浪", image: "radial-gradient(circle at 50% 0, transparent 7px, C 7.5px 8.5px, transparent 9px)", size: "20px 12px" },
  { id: "stars", label: "星点", image: "radial-gradient(C 1px, transparent 1.4px), radial-gradient(C 0.7px, transparent 1.1px)", size: "37px 37px, 23px 23px" },
  { id: "lattice", label: "回纹", image: "linear-gradient(C 2px, transparent 2px), linear-gradient(90deg, C 2px, transparent 2px), linear-gradient(C 1px, transparent 1px), linear-gradient(90deg, C 1px, transparent 1px)", size: "32px 32px, 32px 32px, 8px 8px, 8px 8px" },
  { id: "paper", label: "纸纹", image: "repeating-linear-gradient(0deg, C 0 1px, transparent 1px 3px), repeating-linear-gradient(90deg, transparent 0 2px, C 2px 3px, transparent 3px 7px)", size: "auto" }
];
var BODY_COLORS = ["#e8e4dc", "#1f2b45", "#d6d0c6", "#c9c4bd", "#b7aca2", "#8f8a84", "#3a332a", "#2b2b2d"];
var CASE_COLORS = ["#ece7df", "#d8cfc4", "#c8b9ad", "#b9c1b5", "#aab3bd", "#3a3430", "#1b1b1d"];
var FAMILIES = [
  {
    id: "porcelain",
    label: "白瓷极简",
    desc: "暖白底，墨蓝点缀，干净克制",
    swatch: ["#f4f1eb", "#3d4b5c", "#a8834f"],
    apply: {
      family: "porcelain",
      dark: false,
      wallpaper: WALLPAPERS[0].value,
      accent: "#3d4b5c",
      money: "#a8834f",
      mine: { bg: "#3d4b5c", transparency: 0, text: "#ffffff" },
      other: { bg: "#ffffff", transparency: 0, text: "#1f2328" },
      chatBgColor: "#f4f2ee",
      caseStyle: "solid",
      caseColor: "#ece7df",
      caseTransparency: 0,
      caseThickness: 10,
      bodyColor: "#d6d0c6",
      charmColor: "#a8834f"
    }
  },
  {
    id: "morandi",
    label: "莫兰迪",
    desc: "低饱和灰调，柔和安静",
    swatch: ["#dcd2c8", "#8e9a88", "#b08a64"],
    apply: {
      family: "morandi",
      dark: false,
      wallpaper: WALLPAPERS[3].value,
      accent: "#7f8c7a",
      money: "#b08a64",
      mine: { bg: "#8e9a88", transparency: 0, text: "#ffffff" },
      other: { bg: "#f7f4ef", transparency: 0, text: "#3b3733" },
      chatBgColor: "#ebe6df",
      caseStyle: "fabric",
      caseColor: "#c8b9ad",
      caseTransparency: 0,
      caseThickness: 10,
      bodyColor: "#b7aca2",
      charmColor: "#b08a64"
    }
  },
  {
    id: "noir",
    label: "黑金",
    desc: "深黑底，香槟金细线",
    swatch: ["#121112", "#c8a86b", "#ece6da"],
    apply: {
      family: "noir",
      dark: true,
      wallpaper: WALLPAPERS[7].value,
      accent: "#c8a86b",
      money: "#d6b77a",
      mine: { bg: "#c8a86b", transparency: 0, text: "#17130c" },
      other: { bg: "#1f1f22", transparency: 0, text: "#ece6da" },
      chatBgColor: "#0e0e10",
      caseStyle: "leather",
      caseColor: "#1d1b1a",
      caseTransparency: 0,
      caseThickness: 10,
      bodyColor: "#3a332a",
      charmColor: "#c8a86b"
    }
  },
  fam("cream", "奶油", "奶黄底、焦糖色，圆润软糯", 9, { bg: "#fbf4e8", card: "#fffbf3", text: "#4a3a2a", sub: "#a08c74", line: "rgba(120, 90, 50, 0.14)", onWall: "#4a3a2a", icon: "#fff6e6", iconFg: "#c0844a" }, "#c0844a", "#d9963f", { pattern: "dots", iconStyle: "solid", corner: "round", caseStyle: "jelly", caseColor: "#f6e2c3", bodyColor: "#e8e4dc", mineText: "#ffffff" }),
  fam("sakura", "樱花", "粉白底、樱花粉，碎花点缀", 10, { bg: "#fdf3f5", card: "#fffafb", text: "#4b3036", sub: "#b08a93", line: "rgba(160, 80, 100, 0.13)", onWall: "#5a3440", icon: "#fff0f3", iconFg: "#e07a95" }, "#e07a95", "#e6a23c", { pattern: "floral", iconStyle: "line", corner: "round", caseStyle: "plush", caseColor: "#f7d3dc", bodyColor: "#e8e4dc", mineText: "#ffffff" }),
  fam("mint", "薄荷", "薄荷绿、清爽干净", 11, { bg: "#eef8f3", card: "#fbfffd", text: "#22392f", sub: "#7c9a8c", line: "rgba(40, 110, 80, 0.13)", onWall: "#22392f", icon: "#e3f5ec", iconFg: "#2f9e75" }, "#2f9e75", "#e08a3c", { pattern: "gingham", iconStyle: "solid", corner: "normal", caseStyle: "frosted", caseColor: "#cbeadb", bodyColor: "#e8e4dc", mineText: "#ffffff" }),
  fam("mist", "雾蓝", "灰蓝调、安静理性", 12, { bg: "#eef2f7", card: "#fbfcfe", text: "#1f2a3a", sub: "#7f8ba0", line: "rgba(40, 60, 100, 0.12)", onWall: "#1f2a3a", icon: "#f4f7fb", iconFg: "#4d6a92" }, "#4d6a92", "#c58a3a", { pattern: "grid", iconStyle: "line", corner: "normal", caseStyle: "solid", caseColor: "#cdd8e6", bodyColor: "#1f2b45", mineText: "#ffffff" }),
  fam("film", "复古胶片", "牛皮纸色、旧照片的暖黄", 13, { bg: "#efe4d1", card: "#f8f0e1", text: "#3d2f22", sub: "#97836a", line: "rgba(90, 60, 30, 0.16)", onWall: "#3d2f22", icon: "#f3e6cf", iconFg: "#8a5a32" }, "#8a5a32", "#b5552f", { pattern: "paper", iconStyle: "hand", corner: "square", caseStyle: "leather", caseColor: "#8a5a32", bodyColor: "#d6d0c6", mineText: "#fff8ec" }),
  fam("ink", "水墨", "宣纸白、墨黑、朱砂红，回纹边", 14, { bg: "#f5f3ee", card: "#fdfcf9", text: "#1c1c1c", sub: "#86827a", line: "rgba(0, 0, 0, 0.12)", onWall: "#1c1c1c", icon: "#fdfcf9", iconFg: "#1c1c1c" }, "#a8322d", "#a8322d", { pattern: "lattice", iconStyle: "hand", corner: "square", caseStyle: "fabric", caseColor: "#e9e4d8", bodyColor: "#e8e4dc", mineText: "#ffffff" }),
  fam("cyber", "赛博霓虹", "深紫黑、霓虹粉蓝", 15, { bg: "#0d0a18", card: "#171228", text: "#ece6ff", sub: "#8a80b0", line: "rgba(160, 120, 255, 0.2)", onWall: "#f1e9ff", icon: "#1e1736", iconFg: "#ff4fd8" }, "#ff4fd8", "#3de0ff", { pattern: "grid", iconStyle: "line", corner: "square", caseStyle: "clear", caseColor: "#2a1f4a", bodyColor: "#2b2b2d", mineText: "#120a1c", dark: true }),
  fam("starry", "星空", "夜空蓝、星点、月光金", 16, { bg: "#0b1024", card: "#141b36", text: "#e7ecff", sub: "#8790b8", line: "rgba(150, 170, 255, 0.16)", onWall: "#eef1ff", icon: "#1a2347", iconFg: "#f3d17a" }, "#f3d17a", "#f3d17a", { pattern: "stars", iconStyle: "solid", corner: "round", caseStyle: "solid", caseColor: "#1f2b45", bodyColor: "#1f2b45", mineText: "#141b36", dark: true })
];
for (const f of FAMILIES.slice(0, 3)) Object.assign(f.apply, { palette: null, pattern: "none", iconStyle: "line", corner: "normal" });
function fam(id, label, desc, wall, palette, accent, money, o) {
  return {
    id,
    label,
    desc,
    swatch: [palette.bg, accent, palette.text],
    apply: {
      family: id,
      dark: !!o.dark,
      palette,
      wallpaper: WALLPAPERS[wall].value,
      accent,
      money,
      mine: { bg: accent, transparency: 0, text: o.mineText },
      other: { bg: palette.card, transparency: 0, text: palette.text },
      chatBgColor: palette.bg,
      caseStyle: o.caseStyle,
      caseColor: o.caseColor,
      caseTransparency: o.caseStyle === "clear" ? 70 : 0,
      caseThickness: o.caseStyle === "plush" || o.caseStyle === "jelly" ? 20 : 10,
      bodyColor: o.bodyColor,
      charmColor: accent,
      pattern: o.pattern,
      patternOn: "both",
      patternStrength: o.dark ? 14 : 18,
      iconStyle: o.iconStyle,
      corner: o.corner,
      appAccent: "theme"
    }
  };
}
var DEFAULT_THEME = {
  family: "porcelain",
  caseColor: "#ece7df",
  caseTransparency: 0,
  caseThickness: 10,
  caseStyle: "solid",
  bodyColor: "#d6d0c6",
  caseEars: "none",
  earScale: 1,
  plushHead: false,
  plushPaws: false,
  plushTail: false,
  earImage: null,
  headImage: null,
  charmImage: null,
  wallpaperImage: null,
  backImage: null,
  caseCharacter: "none",
  charm: "none",
  charmColor: "#a8834f",
  wallpaper: WALLPAPERS[0].value,
  mine: { bg: "#3d4b5c", transparency: 0, text: "#ffffff" },
  other: { bg: "#ffffff", transparency: 0, text: "#1f2328" },
  bubbleRadius: 18,
  bubbleFontSize: 15,
  bubbleMaxWidth: 72,
  bubblePadding: 9,
  font: FONTS[0].value,
  dark: false,
  chatBgColor: "#f4f2ee",
  chatBgTransparency: 0,
  chatBgImage: null,
  chatBgDim: 0,
  mineImage: null,
  otherImage: null,
  bubbleSlice: 16,
  bubbleImageRepeat: false,
  showAvatars: false,
  accent: "#3d4b5c",
  money: "#a8834f"
};
var DEFAULT_SETTINGS = {
  visible: false,
  folded: true,
  split: false,
  datingApp: true,
  datingAsked: false,
  guideDone: false,
  guideReply: false,
  lockScreen: true,
  banners: true,
  pos: null,
  idle: "decor",
  decorPos: null,
  decorScale: 0.32,
  launcherPos: null,
  recentColors: [],
  convBgs: {},
  scale: 0,
  enterToSend: true,
  autoReply: true,
  autoUpdate: "smart",
  updateEvery: 3,
  inject: true,
  injectDepth: 1,
  verifySave: true,
  receipts: true,
  stickers: [],
  usage: { days: {} },
  usageLimit: {},
  mvuTimePath: "",
  statusTime: true,
  mvuPlacePath: "",
  mvuWeatherPath: "",
  festivals: true,
  outfits: [],
  decorBack: true,
  replyMode: "auto",
  replyDelay: 6,
  convReply: {},
  themeRev: 2,
  theme: DEFAULT_THEME,
  api: { profiles: [], use: { update: "main", square: "main", shop: "main", people: "main", live: "main" } },
  webImages: false,
  home: { grid: [], dock: [], hidden: [], custom: {} },
  reader: { theme: "paper", fontSize: 18, lineHeight: 1.9, warm: 0, font: "serif", tap: true },
  square: { autoTranslate: false, foreign: "some", batch: "medium", notify: { like: true, repost: true, reply: true, quote: true, follow: true, dm: true }, notifyFollowingOnly: false, fontSize: 14.5 }
};
function rgba(hex, transparency) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const n = m ? parseInt(m[1], 16) : 0;
  const alpha = Math.max(0, Math.min(1, 1 - transparency / 100));
  return `rgba(${n >> 16 & 255}, ${n >> 8 & 255}, ${n & 255}, ${alpha})`;
}
var CHAT_PRESETS = [
  { label: "墨蓝", apply: { mine: { bg: "#3d4b5c", transparency: 0, text: "#ffffff" }, other: { bg: "#ffffff", transparency: 0, text: "#1f2328" }, bubbleRadius: 18, chatBgColor: "#f4f2ee", showAvatars: false } },
  { label: "苹果蓝", apply: { mine: { bg: "#0a84ff", transparency: 0, text: "#ffffff" }, other: { bg: "#e9e9eb", transparency: 0, text: "#111111" }, bubbleRadius: 18, chatBgColor: "#ffffff", showAvatars: false } },
  { label: "经典绿", apply: { mine: { bg: "#95ec69", transparency: 0, text: "#111111" }, other: { bg: "#ffffff", transparency: 0, text: "#111111" }, bubbleRadius: 6, chatBgColor: "#ededed", showAvatars: true } },
  { label: "鼠尾草", apply: { mine: { bg: "#8e9a88", transparency: 0, text: "#ffffff" }, other: { bg: "#f7f4ef", transparency: 0, text: "#3b3733" }, bubbleRadius: 16, chatBgColor: "#ebe6df", showAvatars: true } },
  { label: "豆沙", apply: { mine: { bg: "#b98f8a", transparency: 0, text: "#ffffff" }, other: { bg: "#faf6f3", transparency: 0, text: "#433836" }, bubbleRadius: 20, chatBgColor: "#efe5e1", showAvatars: true } },
  { label: "雾蓝", apply: { mine: { bg: "#8a9bb0", transparency: 0, text: "#ffffff" }, other: { bg: "#f5f6f8", transparency: 0, text: "#2f3640" }, bubbleRadius: 14, chatBgColor: "#e7eaee", showAvatars: false } },
  { label: "奶茶", apply: { mine: { bg: "#d9c3a5", transparency: 0, text: "#3d2f22" }, other: { bg: "#fffaf3", transparency: 0, text: "#4a3f35" }, bubbleRadius: 22, chatBgColor: "#f3ebe0", showAvatars: true } },
  { label: "樱粉", apply: { mine: { bg: "#f2b8c6", transparency: 0, text: "#4a2630" }, other: { bg: "#ffffff", transparency: 0, text: "#3a2b30" }, bubbleRadius: 22, chatBgColor: "#fbf0f2", showAvatars: true } },
  { label: "黑金", apply: { mine: { bg: "#c8a86b", transparency: 0, text: "#17130c" }, other: { bg: "#1f1f22", transparency: 0, text: "#ece6da" }, bubbleRadius: 16, chatBgColor: "#0e0e10", showAvatars: false } },
  { label: "夜间", apply: { mine: { bg: "#3a3a3c", transparency: 0, text: "#ffffff" }, other: { bg: "#1c1c1e", transparency: 0, text: "#e5e5ea" }, bubbleRadius: 18, chatBgColor: "#000000", showAvatars: false } },
  { label: "玻璃", apply: { mine: { bg: "#ffffff", transparency: 35, text: "#1f2328" }, other: { bg: "#ffffff", transparency: 60, text: "#1f2328" }, bubbleRadius: 20, chatBgTransparency: 100, showAvatars: false } },
  { label: "方正", apply: { mine: { bg: "#2f3640", transparency: 0, text: "#ffffff" }, other: { bg: "#ffffff", transparency: 0, text: "#2f3640" }, bubbleRadius: 4, chatBgColor: "#f1f1f1", showAvatars: true } }
];
var ACCENTS = ["#3d4b5c", "#7f8c7a", "#c8a86b", "#b98f8a", "#8a9bb0", "#0a84ff", "#07c160"];
var OUTFIT_PRESETS = [
  { name: "垂耳小狗", theme: { ...FAMILIES[0].apply, caseStyle: "plush", caseColor: "#f4f1ea", caseThickness: 20, caseCharacter: "dog", caseEars: "dog", earScale: 1, plushHead: false, plushTail: false, charm: "none" } },
  { name: "奶油小熊", theme: { ...FAMILIES[0].apply, caseStyle: "plush", caseColor: "#ead8c2", caseThickness: 20, caseCharacter: "bear", caseEars: "bear", earScale: 1, plushHead: false, plushTail: true, charm: "none" } },
  { name: "果冻兔", theme: { ...FAMILIES[1].apply, caseStyle: "jelly", caseColor: "#f2c4cf", caseThickness: 18, caseCharacter: "bunny", caseEars: "bunny", earScale: 1, plushHead: false, plushTail: false, charm: "none" } },
  { name: "熊猫", theme: { ...FAMILIES[0].apply, caseStyle: "plush", caseColor: "#f7f6f3", caseThickness: 20, caseCharacter: "panda", caseEars: "bear", earScale: 0.9, plushHead: false, plushTail: false, charm: "none" } },
  { name: "小青蛙", theme: { ...FAMILIES[1].apply, caseStyle: "jelly", caseColor: "#b9d39a", caseThickness: 18, caseCharacter: "frog", caseEars: "frog", earScale: 1, plushHead: false, plushTail: false, charm: "none" } },
  { name: "小羊", theme: { ...FAMILIES[1].apply, caseStyle: "plush", caseColor: "#f3ede2", caseThickness: 20, caseCharacter: "sheep", caseEars: "sheep", earScale: 1, plushHead: false, plushTail: true, charm: "none" } },
  { name: "灰猫", theme: { ...FAMILIES[1].apply, caseStyle: "plush", caseColor: "#b8bcc4", caseThickness: 20, caseCharacter: "cat", caseEars: "cat", earScale: 1, plushHead: false, plushTail: true, charm: "none" } },
  { name: "黑金皮革", theme: { ...FAMILIES[2].apply, caseCharacter: "none", caseEars: "none", plushHead: false, plushTail: false } }
];
function normalizeApi(api) {
  api.profiles ??= [];
  api.use ??= { update: "main", square: "main", shop: "main", people: "main", live: "main" };
  api.use.live ??= "main";
  if (api.url && !api.profiles.length) {
    api.profiles.push({ id: "p_old", name: "备用 API", url: api.url, key: api.key ?? "", model: api.model ?? "", models: api.model ? [api.model] : [] });
    for (const k of Object.keys(api.use)) if (api.use[k] === "alt") api.use[k] = "p_old";
  }
  delete api.url;
  delete api.key;
  delete api.model;
  for (const k of Object.keys(api.use)) if (api.use[k] !== "main" && !api.profiles.some((p) => p.id === api.use[k])) api.use[k] = "main";
  return api;
}

// src/host/api.ts
function base(url) {
  let u = url.trim().replace(/\/+$/, "");
  u = u.replace(/\/chat\/completions$/, "").replace(/\/models$/, "");
  return /\/v\d+[a-z]*$/.test(u) ? u : `${u}/v1`;
}
function headers(p) {
  return { "Content-Type": "application/json", ...p.key ? { Authorization: `Bearer ${p.key}` } : {} };
}
function netError(e) {
  return new Error(`连不上（${e.message}）。可能是地址错了，或这家服务不允许从浏览器直接调用（跨域限制）`);
}
async function httpError(res) {
  const text = await res.text().catch(() => "");
  return new Error(`返回 ${res.status}${res.status === 401 || res.status === 403 ? "：密钥不对或没有权限" : res.status === 404 ? "：地址或模型名不对" : ""}${text ? `（${text.slice(0, 120)}）` : ""}`);
}
function profileFor(api, feature) {
  if (!api) return null;
  normalizeApi(api);
  const id = api.use[feature];
  if (!id || id === "main") return null;
  const p = api.profiles.find((x) => x.id === id);
  return p && p.url.trim() && p.model.trim() ? p : null;
}
async function fetchModels(p) {
  let res;
  try {
    res = await fetch(`${base(p.url)}/models`, { headers: headers(p) });
  } catch (e) {
    throw netError(e);
  }
  if (!res.ok) throw await httpError(res);
  const j = await res.json().catch(() => null);
  const list = (j?.data ?? j?.models ?? []).map((m) => String(m.id ?? m.name ?? "")).filter(Boolean);
  if (!list.length) throw new Error("接口没有返回模型列表，可以手动填写模型名");
  return [...new Set(list)].sort();
}
async function callProfile(p, req) {
  let res;
  try {
    res = await fetch(`${base(p.url)}/chat/completions`, {
      method: "POST",
      headers: headers(p),
      body: JSON.stringify({ model: p.model, messages: [{ role: "system", content: req.system }, { role: "user", content: req.user }], temperature: 0.9 })
    });
  } catch (e) {
    throw netError(e);
  }
  if (!res.ok) throw await httpError(res);
  const j = await res.json().catch(() => null);
  const out = j?.choices?.[0]?.message?.content;
  if (typeof out !== "string") throw new Error("返回格式看不懂（需要 OpenAI 兼容格式）");
  return out;
}
async function testProfile(p) {
  if (!p.url.trim()) return "先填地址";
  if (!p.model.trim()) return "先选或填一个模型";
  try {
    const out = await callProfile(p, { system: "只回复两个字：收到", user: "测试" });
    return `连接成功：${out.trim().slice(0, 20)}`;
  } catch (e) {
    return e.message;
  }
}

// src/core/usage.ts
function dayKey(d = /* @__PURE__ */ new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function recordUsage(u, feature, chars, now2 = /* @__PURE__ */ new Date()) {
  const k = dayKey(now2);
  u.days ??= {};
  const day = u.days[k] ??= {};
  const f = day[feature] ??= { calls: 0, chars: 0 };
  f.calls += 1;
  f.chars += Math.max(0, Math.round(chars));
  const keys = Object.keys(u.days).sort();
  for (const old of keys.slice(0, Math.max(0, keys.length - 30))) delete u.days[old];
}
function usageOn(u, feature, now2 = /* @__PURE__ */ new Date()) {
  return u?.days?.[dayKey(now2)]?.[feature] ?? { calls: 0, chars: 0 };
}
function usageRecent(u, n = 7, now2 = /* @__PURE__ */ new Date()) {
  let calls = 0;
  let chars = 0;
  for (let i = 0; i < n; i++) {
    const d = new Date(now2);
    d.setDate(d.getDate() - i);
    for (const f of Object.values(u?.days?.[dayKey(d)] ?? {})) {
      calls += f.calls;
      chars += f.chars;
    }
  }
  return { calls, chars };
}
function overLimit(u, limits, feature, label, now2 = /* @__PURE__ */ new Date()) {
  const max = limits?.[feature] ?? 0;
  if (!max) return null;
  const n = usageOn(u, feature, now2).calls;
  return n >= max ? `今天「${label}」已经调用了 ${n} 次，到了你设的上限（设置 → 模型与更新 → 用量）` : null;
}
function fmtChars(n) {
  return n >= 1e4 ? `${(n / 1e4).toFixed(1)} 万字` : n >= 1e3 ? `${(n / 1e3).toFixed(1)} 千字` : `${n} 字`;
}

// src/host/st.ts
var FEATURE_LABEL = { update: "消息和正文后更新", square: "广场", shop: "商店", people: "导入 / 生成人物", live: "电话、小游戏、收邮件、排课表" };
var META_KEY = "stphone";
var SETTINGS_KEY = "stphone";
var INJECT_KEY = "stphone_state";
function ctx() {
  const st = globalThis.SillyTavern;
  if (!st) throw new Error("没有检测到 SillyTavern");
  return st.getContext();
}
function hasChat() {
  const c = ctx();
  return !!c.chatId && (c.characterId !== void 0 || !!c.groupId);
}
function chatKey() {
  const c = ctx();
  return c.groupId ? `g:${c.groupId}:${c.chatId}` : `c:${c.characterId}:${c.chatId}`;
}
function integrity() {
  return String(ctx().chatMetadata?.integrity ?? "");
}
function chatView() {
  const chat = ctx().chat ?? [];
  return {
    messages: chat.map((m) => {
      if (!m.stphone_mid) m.stphone_mid = newId("m");
      return {
        mid: String(m.stphone_mid),
        swipe: Number(m.swipe_id ?? 0),
        isUser: !!m.is_user,
        isSystem: !!m.is_system,
        text: String(m.mes ?? "")
      };
    })
  };
}
function messageAt(index) {
  return ctx().chat?.[index];
}
function opsAnchor() {
  const view = chatView();
  for (let i = view.messages.length - 1; i >= 0; i--) {
    const m = view.messages[i];
    if (m && m.isUser && !m.isSystem) return { mid: m.mid };
  }
  const first = view.messages[0];
  return first ? { mid: first.mid } : null;
}
function replyAnchor(index) {
  const m = messageAt(index);
  if (!m || m.is_user || m.is_system) return null;
  chatView();
  return { mid: String(m.stphone_mid), swipe: Number(m.swipe_id ?? 0) };
}
async function readSavedArchive() {
  const c = ctx();
  let res;
  if (c.groupId) {
    res = await fetch("/api/chats/group/get", {
      method: "POST",
      headers: c.getRequestHeaders(),
      cache: "no-cache",
      body: JSON.stringify({ id: c.chatId })
    });
  } else {
    const ch = c.characters?.[c.characterId];
    if (!ch) return void 0;
    res = await fetch("/api/chats/get", {
      method: "POST",
      headers: c.getRequestHeaders(),
      cache: "no-cache",
      body: JSON.stringify({ ch_name: ch.name, file_name: c.chatId, avatar_url: ch.avatar })
    });
  }
  if (!res.ok) throw new Error(`回读失败（${res.status}）`);
  const data = await res.json();
  const header = Array.isArray(data) ? data[0] : void 0;
  return header?.chat_metadata?.[META_KEY];
}
function makePersister(opts) {
  return {
    async save(next, saveOpts) {
      const c = ctx();
      const meta = c.chatMetadata;
      if (!meta) throw new Error("当前没有打开的聊天");
      const prev = meta[META_KEY];
      meta[META_KEY] = next;
      try {
        await c.saveMetadata();
        if (ctx().chatMetadata !== meta) throw new Error("保存期间切换了聊天");
        if (opts.verify() && !saveOpts?.light) {
          const saved = await readSavedArchive();
          if (!saved || saved.archiveId !== next.archiveId || saved.rev !== next.rev) {
            throw new Error("聊天文件中没有找到刚保存的手机数据，可能保存失败");
          }
        }
      } catch (e) {
        if (ctx().chatMetadata === meta) meta[META_KEY] = prev;
        throw e;
      }
    }
  };
}
async function generateQuiet(req) {
  const settings = getSettingsRef();
  const feature = req.feature ?? "update";
  const block = overLimit(settings?.usage, settings?.usageLimit, feature, FEATURE_LABEL[feature] ?? feature);
  if (block) throw new Error(block);
  const prof = profileFor(settings?.api, feature);
  const out = prof ? await callProfile(prof, req) : String(await ctx().generateRaw({ systemPrompt: req.system, prompt: req.user }) ?? "");
  if (settings) {
    settings.usage ??= { days: {} };
    recordUsage(settings.usage, feature, req.system.length + req.user.length + out.length);
    saveSettings();
  }
  return out;
}
function getSettingsRef() {
  return ctx().extensionSettings?.[SETTINGS_KEY];
}
function setInjection(text, depth) {
  const c = ctx();
  const value = text ? text.replaceAll("{{user}}", String(c.name1 ?? "{{user}}")) : "";
  c.setExtensionPrompt(INJECT_KEY, value, 1, depth, false, 0);
}
function names() {
  const c = ctx();
  return { user: String(c.name1 ?? "我"), char: String(c.name2 ?? "") };
}
function loreExcerpt(limit = 2500) {
  const c = ctx();
  let fields = {};
  try {
    fields = c.getCharacterCardFields?.() ?? {};
  } catch {
    fields = {};
  }
  const cut = (t, n) => t.length > n ? `${t.slice(0, n)}…` : t;
  const persona = fields.persona ? `【{{user}} 人设】${cut(String(fields.persona), Math.round(limit * 0.3))}` : "";
  const rest = Math.max(400, limit - persona.length);
  const char = [fields.description && `【角色】${fields.description}`, fields.personality && `【性格】${fields.personality}`, fields.scenario && `【场景】${fields.scenario}`].filter(Boolean).join("\n");
  return [cut(char, rest), persona].filter(Boolean).join("\n");
}
function recentStory(beforeIndex, count = 6, perMessage = 600) {
  const chat = ctx().chat ?? [];
  const out = [];
  for (let i = Math.min(beforeIndex, chat.length) - 1; i >= 0 && out.length < count; i--) {
    const m = chat[i];
    if (!m || m.is_system) continue;
    const raw = String(m.mes ?? "");
    const t = cleanStory(raw) || storyMeta(raw).summary || "";
    if (!t) continue;
    out.unshift({ speaker: String(m.name ?? (m.is_user ? "玩家" : "角色")), text: t.length > perMessage ? `${t.slice(0, perMessage)}…` : t });
  }
  return out;
}
function lastUserTextBefore(index) {
  const chat = ctx().chat ?? [];
  for (let i = index - 1; i >= 0; i--) {
    const m = chat[i];
    if (m?.is_user && !m.is_system) return cleanStory(String(m.mes ?? ""));
  }
  return void 0;
}
function getSettings(defaults) {
  const c = ctx();
  const all = c.extensionSettings;
  const cur2 = all[SETTINGS_KEY];
  all[SETTINGS_KEY] = deepMerge(structuredClone(defaults), cur2 ?? {});
  return all[SETTINGS_KEY];
}
function saveSettings() {
  ctx().saveSettingsDebounced();
}
function deepMerge(base2, over) {
  if (!over || typeof over !== "object" || Array.isArray(over)) return base2;
  const out = base2;
  for (const [k, v] of Object.entries(over)) {
    if (v && typeof v === "object" && !Array.isArray(v) && out[k] && typeof out[k] === "object") out[k] = deepMerge(out[k], v);
    else if (v !== void 0) out[k] = v;
  }
  return out;
}
function entriesOf(book, data) {
  const raw = data?.entries;
  const list = Array.isArray(raw) ? raw : raw && typeof raw === "object" ? Object.values(raw) : [];
  return list.filter((e) => e && !e.disable && e.enabled !== false && String(e.content ?? "").trim()).map((e) => ({
    book,
    title: String(e.comment ?? e.name ?? ""),
    keys: (Array.isArray(e.key) ? e.key : Array.isArray(e.keys) ? e.keys : []).map(String),
    content: String(e.content ?? "")
  }));
}
function currentCharacters() {
  const c = ctx();
  if (c.groupId) {
    const g = (c.groups ?? []).find((x) => x.id === c.groupId);
    const members = g?.members ?? [];
    return (c.characters ?? []).filter((ch2) => members.includes(ch2.avatar));
  }
  const ch = c.characters?.[c.characterId];
  return ch ? [ch] : [];
}
async function loreEntries() {
  const c = ctx();
  const out = [];
  const names2 = /* @__PURE__ */ new Set();
  for (const ch of currentCharacters()) {
    const embedded = ch?.data?.character_book;
    if (embedded) out.push(...entriesOf(embedded.name || `${ch.name} 内嵌世界书`, embedded));
    const primary = ch?.data?.extensions?.world;
    if (primary) names2.add(String(primary));
  }
  const chatBook = c.chatMetadata?.world_info;
  if (chatBook) names2.add(String(chatBook));
  try {
    const th = globalThis.TavernHelper;
    const r = th?.getCharWorldbookNames?.("current");
    if (r?.primary) names2.add(String(r.primary));
    for (const n of r?.additional ?? []) names2.add(String(n));
  } catch {
  }
  for (const name of names2) {
    try {
      const data = await c.loadWorldInfo?.(name);
      if (data) out.push(...entriesOf(name, data));
    } catch (e) {
      console.warn("[stphone] 读取世界书失败", name, e);
    }
  }
  const seen = /* @__PURE__ */ new Set();
  return out.filter((e) => {
    const k = `${e.title}|${e.content.slice(0, 80)}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
function isFormatEntry(e) {
  if (/^TavernDB-ACU-(?!CustomExport-(?:纪要|重要角色表)-\d)/i.test(e.title)) return true;
  if (/聊天气泡|状态栏|表情包|输出格式|格式|美化|前端|正则|regex|status/i.test(e.title)) return true;
  const head = e.content.slice(0, 300);
  return /^\s*<\w*(?:format|status|library|style)\w*>/i.test(head) || /输出格式|必须严格遵循|每次(?:正文|回复)(?:结束后|末尾)/.test(head);
}
function isMemoryEntry(e) {
  return /纪要|总结|摘要|summary|记忆|回忆录|重要角色表/i.test(e.title) && !/索引|包裹|表头|Wrapper|Config|ReadableDataTable/i.test(e.title);
}
var loreMemory = "";
async function refreshLoreMemory(limit = 2400) {
  try {
    const list = (await loreEntries()).filter(isMemoryEntry);
    const pieces = [];
    let total = 0;
    for (const e of [...list].reverse()) {
      const piece = e.content.trim().slice(0, 600);
      if (total + piece.length > limit) break;
      pieces.unshift(piece);
      total += piece.length;
    }
    loreMemory = pieces.join("\n");
  } catch {
    loreMemory = "";
  }
}
function characterCards(limitEach = 3e3) {
  return currentCharacters().map((ch) => {
    const d = ch?.data ?? ch;
    const text = [d.description && `【描述】${d.description}`, d.personality && `【性格】${d.personality}`, d.scenario && `【场景】${d.scenario}`, d.first_mes && `【开场白】${d.first_mes}`].filter(Boolean).join("\n");
    return { name: String(ch.name ?? ""), text: text.length > limitEach ? `${text.slice(0, limitEach)}…` : text };
  });
}
function personaText() {
  try {
    return String(ctx().getCharacterCardFields?.()?.persona ?? "");
  } catch {
    return "";
  }
}
function memoryExcerpt(limit = 3e3, each = 1500) {
  let prompts = {};
  try {
    prompts = ctx().extensionPrompts ?? {};
  } catch {
    return "";
  }
  const parts2 = [];
  let total = 0;
  for (const [key, p] of Object.entries(prompts)) {
    if (key === INJECT_KEY) continue;
    const v = String(p?.value ?? "").trim();
    if (!v) continue;
    const piece = v.length > each ? `${v.slice(0, each)}…` : v;
    if (total + piece.length > limit) break;
    parts2.push(piece);
    total += piece.length;
  }
  if (loreMemory && !parts2.some((p) => p.includes(loreMemory.slice(0, 40)))) parts2.push(`（世界书里的记忆 / 纪要）
${loreMemory.slice(0, Math.max(600, limit - total))}`);
  return parts2.join("\n---\n");
}
function mvuData(index) {
  try {
    const th = globalThis.TavernHelper;
    const v2 = th?.getVariables?.({ type: "message", message_id: index });
    if (v2?.stat_data) return v2.stat_data;
  } catch {
  }
  const m = messageAt(index);
  const v = m?.variables?.[Number(m?.swipe_id ?? 0)];
  return v?.stat_data ?? null;
}
function plain(v) {
  if (Array.isArray(v)) return plain(v[0]);
  if (typeof v === "string" || typeof v === "number") return String(v);
  return null;
}
function byPath(data, path) {
  let cur2 = data;
  for (const k of path.split(".").map((x) => x.trim()).filter(Boolean)) {
    if (cur2 === null || typeof cur2 !== "object") return null;
    cur2 = Array.isArray(cur2) && !(k in cur2) ? cur2[0]?.[k] : cur2[k];
  }
  return plain(cur2);
}
function findKey(data, re, avoid) {
  const queue = [data];
  let guard = 0;
  while (queue.length && guard++ < 2e3) {
    const cur2 = queue.shift();
    if (!cur2 || typeof cur2 !== "object") continue;
    for (const [k, v] of Object.entries(cur2)) {
      if (re.test(k) && !(avoid && avoid.test(k))) {
        const p = plain(v);
        if (p) return p;
      }
    }
    for (const v of Object.values(cur2)) if (v && typeof v === "object" && !Array.isArray(v)) queue.push(v);
  }
  return null;
}
function mvuClock(index, paths) {
  const data = mvuData(index);
  if (!data) return null;
  const pick = (path, re, avoid) => path?.trim() ? byPath(data, path) : findKey(data, re, avoid);
  const time = pick(paths.time, /^(当前时间|时间|现在时间|current_?time|time|datetime)$/i);
  const date = paths.time?.trim() ? null : findKey(data, /^(当前日期|日期|date|current_?date)$/i);
  const text = [date, time].filter(Boolean).join(" ");
  if (!text) return null;
  const place = pick(paths.place, /^(当前地点|地点|当前位置|位置|所在地|location|place)$/i);
  const weather = pick(paths.weather, /^(天气|当前天气|weather)$/i);
  return { text, ...place ? { place } : {}, ...weather ? { weather } : {} };
}

// src/stickers.ts
var BUILTIN_STICKERS = [
  { id: "b:ok", meaning: "好的", glyph: "👌" },
  { id: "b:laugh", meaning: "笑死", glyph: "🤣" },
  { id: "b:hug", meaning: "抱抱", glyph: "🫂" },
  { id: "b:cry", meaning: "哭哭", glyph: "😭" },
  { id: "b:aggrieved", meaning: "委屈", glyph: "🥺" },
  { id: "b:speechless", meaning: "无语", glyph: "🙄" },
  { id: "b:angry", meaning: "生气", glyph: "😤" },
  { id: "b:think", meaning: "思考", glyph: "🤔" },
  { id: "b:sleepy", meaning: "困了", glyph: "😪" },
  { id: "b:shy", meaning: "害羞", glyph: "☺️" },
  { id: "b:love", meaning: "喜欢你", glyph: "🥰" },
  { id: "b:heart", meaning: "比心", glyph: "🫶" },
  { id: "b:thanks", meaning: "谢谢", glyph: "🙏" },
  { id: "b:bye", meaning: "拜拜", glyph: "👋" },
  { id: "b:party", meaning: "庆祝", glyph: "🎉" },
  { id: "b:shock", meaning: "震惊", glyph: "😳" },
  { id: "b:sweat", meaning: "尴尬", glyph: "😅" },
  { id: "b:goodnight", meaning: "晚安", glyph: "🌙" },
  { id: "b:coffee", meaning: "摸鱼", glyph: "☕" },
  { id: "b:strong", meaning: "加油", glyph: "💪" }
];
function allStickers(settings) {
  return [...settings.stickers, ...BUILTIN_STICKERS];
}
function builtinGlyph(id) {
  return BUILTIN_STICKERS.find((s) => s.id === id)?.glyph;
}

// src/core/square-prompt.ts
var RULES3 = `你是“小手机”插件里「广场」App 的内容生成器。广场是一个类似 Twitter / X 的公开社交平台：不用加好友，谁都可以看、点赞、评论、转发、引用、关注、私信。你不写剧情，只按格式输出候选提议，程序校验后生效。

${SHARED_RULES}

世界观：
1. 广场存在于剧情的世界里，用户来自这个世界观允许的地方。平台的风格、能聊的事、科技水平都要符合世界设定（古代/架空/校园/末日等世界就按该世界的“网络”来写）。
2. 用户分两类：
   - 路人账号：大多数内容来自他们。先用 sq.account 创建再发帖。网名、简介、粉丝数都要像真的：有学生、打工人、追星的、营销号、新闻号、段子手、宠物博主、摄影、游戏、地方号、外国网友……多数是普通人（几十到几千粉），少数大 V。
   - 认识的人：人物列表里的人可能也有账号，但只在符合人设时才有（不爱上网的人就没有）。可以是实名（open=true，熟人一看就知道是谁），也可以是小号（open=false，网名看不出是谁）。用 account.person 写人物 ID。他们发的内容要符合人设、当前剧情和知识范围，不能泄露他们不会公开说的事。
3. {{user}} 有自己的网名账号（ID "user"）。你永远不能替 {{user}} 发帖、点赞、转发、关注或私信；actor 不能是 "user"。路人不知道 {{user}} 是谁，除非剧情里已经公开。
4. 语言与说话风格（非常重要）：
   - 每个账号有 lang（zh/en/ja/ko/fr/de/es/ru/pt/it/th/vi/ar）和 region，用自己的语言发帖。世界观里有哪些国家、地区、语言，就只用那些；架空或古代世界没有“外国”的，就用这个世界里的不同地域、方言和阶层来体现差异。
   - 非中文的帖子和私信，content.text 写原文，content.trans 写自然的中文翻译。中文帖子不写 trans。
   - 写出各地真实网友的说话习惯（缩写、网络用语、标点、敬语和语气），但要因人而异：同一个国家的人说话也各不相同，不要每个外国账号都塞满同几个梗词或表情，像真人随手发的就好。
   - 中文账号也要有差别：年龄、职业、圈子、性格不同，用词、长短、标点习惯就不同；营销号、新闻号、个人号的口吻明显不一样。不要每条都一个腔调，也不要每条都玩梗。
5. 帖子内容要有生活感和多样性：吐槽、日常、新闻、求助、晒图（content.image 写图片描述）、抬杠、玩梗、广告、深夜 emo、和剧情世界里正在发生的事有关的讨论。可以带 #话题#。不要写成剧情旁白。
6. ID：只能引用下方列出的账号 ID 和帖子 ID。新账号用 sq.account 的 ref，同批里用 "$ref" 引用；同批新帖子也可以用 "$帖子的ref" 被回复或引用。
7. ago：帖子大概是多少分钟以前发的（0=刚刚）。likes / reposts：除了你单独列出的互动之外，帖子已有的点赞、转发数，按账号影响力给，普通人通常是 0~几十。

可用提议（JSON）：
- 新账号：{"ref":"a1","type":"sq.account","origin":"npc_initiative","account":{"handle":"英文/拼音用户名","name":"网名","bio":"简介","lang":"<语言代码>","region":"国家/地区","followers":"<粉丝数>","following":"<关注数>","verified":false,"person":"可选，人物ID","open":false}}
- 发帖：{"ref":"p1","type":"sq.post","origin":"npc_initiative","actor":"账号ID或$ref","content":{"text":"原文","trans":"中文翻译（非中文时）","image":"可选，图片描述"},"lang":"<语言代码>","tags":["话题"],"ago":"<几分钟前>","likes":"<点赞数>","reposts":"<转发数>"}
- 回复：sq.post 加 "replyTo":"帖子ID"；引用转发：加 "quote":"帖子ID"
- 点赞 / 转发：{"type":"sq.like","origin":"npc_initiative","actor":"账号ID","post":"帖子ID"}（sq.repost 同理）
- 关注：{"type":"sq.follow","origin":"npc_initiative","actor":"账号ID","target":"user 或账号ID"}
- 私信 {{user}}：{"type":"sq.dm","origin":"npc_initiative","actor":"账号ID","content":{"text":"…","trans":"…"}}
- 热搜：{"type":"sq.trend","origin":"npc_initiative","topics":[{"tag":"话题","heat":"<热度数字>","desc":"一句话说明","story":false}]}（story=true 表示和剧情里正在发生的事有关）

输出格式：只输出
<stphone_update>{"v":${PROTOCOL_VERSION},"proposals":[...]}</stphone_update>
不要输出其他文字。`;
var fmtPost = (a, st, p) => {
  const extra = [p.replyTo ? `回复 ${p.replyTo}` : "", p.quote ? `引用 ${p.quote}` : ""].filter(Boolean).join("，");
  return `[${p.id}] ${sqName(a, st, p.author)}(${p.author})${extra ? `（${extra}）` : ""}：${p.text}${p.trans ? `（中文：${p.trans}）` : ""}${p.image ? ` [图片：${p.image}]` : ""}｜赞 ${likeCount(p)} 转 ${repostCount(p)} 评 ${p.replies.length}`;
};
function buildSquarePrompt(a, chat, input) {
  const st = squareState(a, chat);
  const people = Object.values(a.people).filter((p) => !p.status).map((p) => `- ${p.id}｜${p.name}｜${p.summary}${p.speechStyle ? `｜说话风格：${p.speechStyle}` : ""}${personNotes(p)}`);
  const accounts = [...st.accounts.values()].sort((x, y) => y.seq - x.seq).slice(0, 40).filter((x) => !a.sqMe?.blocked?.includes(x.id)).map((x) => `- ${x.id}｜${x.name} @${x.handle}｜${LANGS[x.lang] ?? x.lang}${x.region ? `·${x.region}` : ""}｜粉丝 ${x.baseFollowers}${x.verified ? "｜认证" : ""}${x.person ? `｜是 ${displayName(a, x.person)}(${x.person}) 的${x.open ? "实名" : "小号"}账号` : ""}｜${x.bio}${st.following.has(x.id) ? "｜{{user}} 关注了" : ""}${st.followers.has(x.id) ? "｜关注了 {{user}}" : ""}`);
  const posts = [...st.posts.values()].sort((x, y) => y.seq - x.seq);
  const recent = posts.filter((p) => p.author !== "user").slice(0, 24).reverse().map((p) => fmtPost(a, st, p));
  const mine = posts.filter((p) => p.author === "user").slice(0, 8).reverse().map((p) => {
    const replies = p.replies.map((r) => st.posts.get(r)).filter(Boolean).slice(-6);
    return [fmtPost(a, st, p), ...replies.map((r) => `    └ ${fmtPost(a, st, r)}`)].join("\n");
  });
  const me = a.sqMe;
  const foreign = input.foreign === "few" ? "外地 / 外国用户很少，以本地用户为主" : input.foreign === "many" ? "外地 / 外国用户比较多" : "有一部分外地 / 外国用户";
  let task;
  switch (input.mode) {
    case "feed":
      task = `任务：{{user}} 刷新了广场首页。生成一批新内容：${st.accounts.size < 12 ? "先创建 6~10 个各不相同的新账号（不同圈子、年龄、国家），" : "可以加 1~3 个新账号，"}再发 ${input.batch === "small" ? "5~8" : input.batch === "large" ? "14~20" : "8~14"} 条帖子（大部分是路人，少量回复/引用已有帖子，点赞转发若干）。认识的人如果有账号且此刻会上网，也可以发。${st.trends.length ? "" : "同时给出一份 10 条左右的热搜榜。"}`;
      break;
    case "trends":
      task = "任务：更新热搜榜（10~12 条，热度从高到低）。按世界观和此刻的时间：有新闻、娱乐、生活、梗；和剧情里正在发生的事有关的标 story=true（只有剧情里真的发生、而且会被公众知道的事才能上热搜）。另外发 4~6 条热门话题下的帖子。";
      break;
    case "topic":
      task = `任务：{{user}} 点进了话题 #${input.tag ?? ""}#。生成这个话题下 6~10 条不同立场、不同风格的帖子（可以新建账号），帖子 tags 里要有这个话题。`;
      break;
    case "account": {
      const acc = input.account ? st.accounts.get(input.account) : void 0;
      task = `任务：{{user}} 打开了 ${acc ? `${acc.name}(${acc.id})` : "某个账号"} 的主页。补充这个账号过去发过的 3~6 条帖子（ago 从几小时到几天前），风格、语言要和账号一致${acc?.person ? "，内容符合这个人物的人设和剧情，别泄露 TA 不会公开说的事" : ""}。不要替别的账号发帖。`;
      break;
    }
    case "react": {
      const p = input.post ? st.posts.get(input.post) : void 0;
      task = `任务：{{user}} 刚在广场发了${p?.replyTo ? "一条回复" : p?.quote ? "一条引用转发" : "一条帖子"}${p ? `：[${p.id}]「${p.text}」` : ""}。按 {{user}} 的粉丝数（${st.followers.size} 个真实关注者）和内容判断会有哪些反应：点赞、回复、转发、引用、关注 {{user}}。普通帖子通常只有零星互动，也可以没人理；内容有梗、有争议或和热点相关才会多。${p?.replyTo ? "被回复的人很可能会回。" : ""}关注了 {{user}} 的熟人可能会注意到。`;
      break;
    }
    case "dm": {
      const acc = input.account ? st.accounts.get(input.account) : void 0;
      task = `任务：{{user}} 刚在广场私信了 ${acc ? `${acc.name}(${acc.id})` : "某个账号"}。判断对方会不会回、回什么（陌生人可能不回、警惕或很热情），用对方账号的语言和风格。只能用 sq.dm，actor 是 ${acc?.id ?? "对方"}。`;
      break;
    }
  }
  const dms = input.mode === "dm" && input.account ? (st.dms.get(input.account) ?? []).slice(-10).map((e) => `${e.actor === "user" ? "{{user}}" : sqName(a, st, e.actor)}：${String(e.payload.text ?? "")}`) : [];
  const sections = [
    `【当前剧情时间】
${describeNow(storyNow(a, chat))}`,
    `【角色与世界设定摘录】
${input.lore || "（无）"}`,
    ...input.memory ? [`【长期记忆】
${input.memory}`] : [],
    `【认识的人（可能有广场账号）】
${people.join("\n") || "（暂无）"}`,
    `【{{user}} 的广场账号】
${me ? `${me.name} @${me.handle}${me.bio ? `｜${me.bio}` : ""}｜粉丝 ${st.followers.size}｜关注 ${st.following.size}${me.public ? "｜认识的人知道这是 {{user}}" : "｜匿名，没人知道这是 {{user}}"}${me.locked ? "｜帖子受保护：只有关注者能看到和互动，不能被转发" : ""}${me.dmFrom === "none" ? "｜关闭了私信" : me.dmFrom === "following" ? "｜只接收 TA 关注的人的私信" : ""}` : "（未设置）"}`,
    `【用户构成】
${foreign}（前提是这个世界观里真的有；没有就不要硬加）。`,
    `【已有账号】
${accounts.join("\n") || "（还没有，需要创建）"}`
  ];
  if (st.trends.length) sections.push(`【当前热搜】
${st.trends.map((t, i) => `${i + 1}. #${t.tag}#  ${t.heat}  ${t.desc}`).join("\n")}`);
  if (recent.length) sections.push(`【最近的帖子】
${recent.join("\n")}`);
  if (mine.length) sections.push(`【{{user}} 的帖子和收到的回复】
${mine.join("\n")}`);
  if (dms.length) sections.push(`【私信记录】
${dms.join("\n")}`);
  sections.push(`【最近剧情】
${input.recentStory.map((m) => `${m.speaker}：${m.text}`).join("\n") || "（无）"}`, task);
  const sub = (s) => s.replaceAll("{{user}}", input.userName).replaceAll("{{char}}", input.charName);
  return { system: sub(RULES3), user: sub(sections.join("\n\n")) };
}

// src/core/shop-prompt.ts
var RULES4 = `你是“小手机”插件里「商店」App 的商品生成器。你不写剧情，只按格式输出商品，程序校验后上架。

${SHARED_RULES}

规则：
1. 商品、店铺、价格水平、配送方式都要符合剧情的世界观和时代（现代都市就是网购平台；古代、架空、末日、校园等世界按那个世界的“集市/商行/补给站/小卖部”来写，但仍然是能在手机上下单的形式）。货币按 {{user}} 钱包的币种和这个世界的物价，price 写“元”为单位的数字（可以带两位小数）。
2. 每个商品写 imgq：2~4 个英文单词（颜色 + 材质 + 物品），描述商品外观，用来搜配图，不要写品牌。
3. 商品要具体、有生活感：真实感的名称（品牌风格、规格、款式写进名称）、店铺名、一句卖点 desc、图片描述 image（像商品主图上看到的样子）、分类 category（2~4 个字）、标签 tags、评分 rating（3.5~5.0）、销量 sold、选项 options（如颜色、尺码、口味，没有就空数组）、标准配送天数 days（同城/跑腿可以是 0.1~0.3，普通 1~4 天，海外 7 天以上）。有折扣时给原价 orig。
4. 每个商品带 2~3 条买家评价 reviews：网名、星级、评价内容，风格各不相同（认真长评、敷衍好评、带图党、吐槽差评、追评），符合这个世界的人说话的方式。
5. 价格有高有低，同一批里不要全是同一类东西。不要出现违法、危险的商品。
6. 你是一个购物平台，不是旁白：平台不知道剧情，也不知道任何人的心事。商品名称、描述、评价里不要出现剧情人物、剧情事件、人物的性格或内心。
7. 送礼推荐（reason）只能用 {{user}} 自己亲眼见过、亲耳听过的事：下方【{{user}} 知道的关于 TA 的事】里的内容。不要写 TA 的内心想法、没对 {{user}} 说过的秘密、设定里写了但 {{user}} 还不知道的背景，也不要替 TA 下结论（“TA 一定会喜欢”“TA 嘴上不说其实……”）。
8. reason 语气克制、像朋友随口给的建议，一句话，十几个字到二十几个字。不要夸张、不要把人设放大成标签（不要写“傲娇的 TA”“高冷的 TA”）。拿不准就写通用、实用的理由，每个商品的理由都要不同。

商品提议格式：
{"type":"shop.item","origin":"npc_initiative","item":{"name":"…","price":"<价格>","orig":"<原价，没折扣就省略>","shop":"…","desc":"…","image":"…","category":"…","tags":["…"],"rating":"<3.5~5.0>","sold":"<销量>","options":[{"name":"<选项名>","values":["<选项>","<选项>"]}],"days":"<配送天数>","imgq":"…","reviews":[{"name":"…","stars":"<1~5>","text":"…"}],"reason":"（可选）","for":"（送礼时写人物ID）","query":"（搜索时写搜索词）"}}

输出格式：只输出
<stphone_update>{"v":${PROTOCOL_VERSION},"proposals":[...]}</stphone_update>
不要输出其他文字。`;
function buildShopPrompt(a, chat, input) {
  const st = shopState(a, chat);
  const w = walletState(a, chat);
  const recent = [...st.items.values()].sort((x, y) => y.seq - x.seq).slice(0, 20).map((i) => `- ${i.name}｜${formatMoney(i.price, w.currency)}｜${i.category}`);
  const bought = st.orders.slice(0, 8).map((o) => `- ${orderLabel(o)}${o.to !== "user" ? `（送给 ${displayName(a, o.to)}）` : ""}`);
  let task;
  switch (input.mode) {
    case "home":
      task = "任务：{{user}} 打开了商店首页。生成 8~10 个“猜你喜欢”的商品。平台只知道季节、天气、{{user}} 大概的身份（学生 / 上班族等）和 TA 在这里买过、搜过什么，所以推荐的是这类人常买的日常好物、当季热卖、和买过的东西相关的商品。不要写 reason，不要提剧情和任何人物。不要和已上架的重复。";
      break;
    case "search":
      task = `任务：{{user}} 搜索了「${input.query ?? ""}」。生成 6~10 个符合搜索词的商品（不同价位、不同店铺，有爆款也有小众），每个商品写 "query":"${input.query ?? ""}"。如果这个东西在这个世界里不存在，就给最接近的替代品。`;
      break;
    case "category":
      task = `任务：{{user}} 点开了「${input.category ?? ""}」分类。生成 6~8 个这个分类下的商品，category 写「${input.category ?? ""}」。`;
      break;
    case "gift": {
      const p = input.person ? a.people[input.person] : void 0;
      task = `任务：{{user}} 想给 ${p ? `${p.name}(${p.id})` : "TA"} 挑礼物。生成 6~8 个可以送给 TA 的商品，每个都写 "for":"${input.person ?? ""}" 和 reason。按 {{user}} 知道的 TA 的年龄身份、看得到的爱好、两人现在的关系来选：关系一般时选稳妥实用的，不要太贵重或太暧昧；至少一半是不会出错的通用礼物。${p ? `
【{{user}} 知道的关于 TA 的事】
${knownAbout(a, chat, p.id)}` : ""}`;
      break;
    }
  }
  const sections = [
    `【当前剧情时间】
${describeNow(storyNow(a, chat))}`,
    `【世界观（只用来决定商品和物价像不像这个世界）】
${input.lore ? input.lore.slice(0, 800) : "（无）"}`,
    `【{{user}} 的钱包】
${w.initialized ? `币种 ${w.currency}，余额 ${formatMoney(w.available, w.currency)}` : "还没设置，按世界观常见的货币和物价来"}`,
    `【已上架的商品（不要重复）】
${recent.join("\n") || "（无）"}`,
    `【{{user}} 最近买过】
${bought.join("\n") || "（无）"}`,
    ...input.mode === "gift" ? [`【最近剧情（只用来判断 {{user}} 亲眼看到过什么）】
${input.recentStory.slice(-4).map((m) => `${m.speaker}：${m.text}`).join("\n") || "（无）"}`] : [],
    task
  ];
  const sub = (s) => s.replaceAll("{{user}}", input.userName).replaceAll("{{char}}", input.charName);
  return { system: sub(RULES4), user: sub(sections.join("\n\n")) };
}
function knownAbout(a, chat, pid) {
  const lines = [];
  const p = a.people[pid];
  if (p?.birthday) lines.push(`生日 ${p.birthday}`);
  const evs = a.events.filter((e) => isEventEffective(a, e, chat) && !a.deletedEvents.includes(e.id));
  const dm = evs.filter((e) => e.type === "dm.send" && !e.payload.group && (e.actor === pid || e.payload.to === pid)).slice(-12);
  if (dm.length) lines.push("最近的私聊：", ...dm.map((e) => `  ${e.actor === "user" ? "{{user}}" : "TA"}：${String(e.payload.text ?? "").slice(0, 60)}`));
  const moments = evs.filter((e) => e.type === "moment.post" && e.actor === pid && e.payload.visibility !== "private").slice(-4);
  if (moments.length) lines.push("TA 的朋友圈：", ...moments.map((e) => `  ${String(e.payload.text ?? "").slice(0, 60)}${e.payload.image ? ` [图片：${String(e.payload.image)}]` : ""}`));
  return lines.join("\n") || "（几乎不了解 TA，只能选通用的礼物）";
}

// src/core/mail-prompt.ts
var RULES5 = `你是“小手机”里「信件」App 的收件服务器，模拟{{user}}这个人在这个世界里会收到的“外部来信”：不在手机通讯录里的人和机构写来的邮件。你不写剧情，只按格式输出，程序校验后放进收件箱。

${SHARED_RULES}

外部来信的要求：
1. 发件人从{{user}}的身份和世界观里来：学生会收到学校（教务处、学院、导师、社团、图书馆）的邮件；上班族会收到公司（HR、部门、同事、客户、合作方）的邮件；在国外读书、工作或有国外朋友 / 合作方的，会收到外文邮件；也可以有平台和服务（快递、银行、订阅、报名确认），但要具体，不写广告垃圾邮件。按设定里能确定的身份来，确定不了就只写最普通、不会出错的那类（比如常用平台的账户通知），宁可少写。
2. 发件人只知道自己那个身份能知道的事：学校只知道学籍和课程，公司只知道工作，平台只知道账户。不要让机构知道剧情里的私事、感情、秘密，也不要通过邮件透露剧情里还没揭晓的事。
3. 【人物列表】里的人不要在这里写信（他们会用自己的身份写），也不要冒充他们。
4. 内容要具体、像真的：有具体的日期、时间、地点、编号、附件名（写成“附件：xxx.pdf”），和【当前剧情时间】对得上（开学、期中、截止日、月底结算、节假日安排）。不同发件人的格式和语气要不同：正式通知、简短的同事邮件、热情的外国朋友、冷冰冰的系统通知，各有各的样子。不要套同一个模板，不要和收件箱里已有的主题重复。
5. 外文邮件：发件人用自己的语言写（英文、日文等），lang 写语言代码（en、ja……），translation 写自然的中文翻译。中文邮件不写 lang 和 translation。
6. 如果这个世界没有电子邮件（古代、奇幻、末日等），就用 style "letter" 写这个世界里会有的来信（官府文书、书院、商行、驿站），或者返回空数组。
7. 不是每次都要有新邮件。没有合理的来信就返回空数组。`;
var FORMAT = `输出格式：只输出
<stphone_update>{"v":${PROTOCOL_VERSION},"proposals":[
  {"type":"mail.send","origin":"npc_initiative","actor":"ext","from":{"name":"发件人或机构名","addr":"邮箱地址"},"cat":"school | work | service | personal | other","style":"email","subject":"主题","content":{"text":"正文"},"lang":"（外文时）en","translation":"（外文时）中文翻译","replyTo":"（回信时）原邮件事件 ID"}
]}</stphone_update>
不要输出其他文字。`;
function buildMailPrompt(a, chat, input) {
  const ms = mailState(a, chat);
  const who3 = (id) => displayName(a, id);
  const inbox = ms.mails.filter((m) => m.to === "user" && m.delivered && m.from === "ext").slice(0, 15).map((m) => `- ${mailPartyName(m, "from", who3)}${m.from === "ext" ? `（${MAIL_CATS[m.cat]}）` : ""}：${m.subject || m.body.slice(0, 20)}`);
  const sent = ms.mails.filter((m) => m.from === "user" && m.to === "ext").slice(0, 6).map((m) => `- 给 ${mailPartyName(m, "to", who3)}${m.ext?.addr ? ` <${m.ext.addr}>` : ""}：${m.subject || m.body.slice(0, 20)}`);
  const people = Object.values(a.people).map((p) => p.name).join("、") || "（无）";
  let task;
  if (input.mode === "reply" && input.mail) {
    const m = input.mail;
    task = `任务：{{user}} 写给 ${m.ext?.name ?? "对方"}${m.ext?.addr ? ` <${m.ext.addr}>` : ""} 的邮件刚刚送到了。按对方的身份判断会不会回、多久回、怎么回：机构按它的办事方式回（可能是自动回复、可能要过几天、可能只说“已收到”）；地址不像真实存在的，可以返回一封“退信”（发件人 Mail Delivery System）；个人按自己的语气和语言回。回信写 "replyTo":"${m.eventId}"，from 用对方的名字和地址，cat 和原来的对象相符。也可以不回（返回空数组）。
{{user}} 寄出的内容：
主题：${m.subject || "（无主题）"}
${m.body.slice(0, 3e3)}`;
  } else {
    task = "任务：{{user}} 打开了邮箱、刷新收件箱。按上面的要求，判断此刻会不会有 0~3 封新的外部来信。";
  }
  const sections = [
    `【当前剧情时间】
${describeNow(storyNow(a, chat))}`,
    `【{{user}} 的身份（用户设定）】
${input.persona || "（没有写，只能从剧情和世界观推断）"}`,
    `【世界观摘录】
${input.lore ? input.lore.slice(0, 1500) : "（无）"}`,
    `【最近剧情（只用来判断{{user}}现在的身份和处境，不要把剧情里的私事写进机构邮件）】
${input.recentStory.slice(-4).map((x) => `${x.speaker}：${x.text.slice(0, 300)}`).join("\n") || "（无）"}`,
    `【人物列表（这些人不在这里写信）】
${people}`,
    `【收件箱里已有的外部来信（不要重复）】
${inbox.join("\n") || "（空）"}`,
    `【{{user}} 写给外部的】
${sent.join("\n") || "（无）"}`,
    task
  ];
  const sub = (s) => s.replaceAll("{{user}}", input.userName).replaceAll("{{char}}", input.charName);
  return { system: sub(`${RULES5}

${FORMAT}`), user: sub(sections.join("\n\n")) };
}

// src/core/games.ts
var GAME_INFO = {
  gomoku: { name: "五子棋", desc: "15×15 棋盘，先连成五子的赢。TA 按性格下：好胜的会认真，温柔的可能让你。" },
  truth: { name: "真心话大冒险", desc: "轮流问真心话或出大冒险，问题按你们现在的关系来，不越界。" },
  guess: { name: "你说我猜", desc: "一方用文字描述一个词，另一方来猜。" },
  soup: { name: "海龟汤", desc: "TA 出一碗“汤”（一个离奇的故事），你只能问是 / 不是的问题，猜出真相。" },
  chain: { name: "接龙 / 飞花令", desc: "成语接龙：首字接上一个的尾字；飞花令：轮流说含有同一个字的诗句。" }
};
var N = 15;
function emptyBoard() {
  return Array(N * N).fill(0);
}
var DIRS = [
  [1, 0],
  [0, 1],
  [1, 1],
  [1, -1]
];
function isWin(b, idx) {
  const who3 = b[idx];
  if (!who3) return false;
  const x0 = idx % N;
  const y0 = Math.floor(idx / N);
  for (const [dx, dy] of DIRS) {
    let n = 1;
    for (const s of [1, -1]) {
      let x = x0 + dx * s;
      let y = y0 + dy * s;
      while (x >= 0 && y >= 0 && x < N && y < N && b[y * N + x] === who3) {
        n++;
        x += dx * s;
        y += dy * s;
      }
    }
    if (n >= 5) return true;
  }
  return false;
}
function lineScore(b, idx, who3) {
  const x0 = idx % N;
  const y0 = Math.floor(idx / N);
  let total = 0;
  for (const [dx, dy] of DIRS) {
    let n = 1;
    let open = 0;
    for (const s of [1, -1]) {
      let x = x0 + dx * s;
      let y = y0 + dy * s;
      while (x >= 0 && y >= 0 && x < N && y < N && b[y * N + x] === who3) {
        n++;
        x += dx * s;
        y += dy * s;
      }
      if (x >= 0 && y >= 0 && x < N && y < N && b[y * N + x] === 0) open++;
    }
    if (n >= 5) total += 1e6;
    else if (n === 4) total += open === 2 ? 1e5 : open === 1 ? 1e4 : 0;
    else if (n === 3) total += open === 2 ? 5e3 : open === 1 ? 500 : 0;
    else if (n === 2) total += open === 2 ? 200 : open === 1 ? 50 : 0;
    else total += open * 5;
  }
  return total;
}
function aiMove(b, level, rnd = Math.random) {
  if (b.every((v) => v === 0)) return Math.floor(N / 2) * N + Math.floor(N / 2);
  const cands = [];
  for (let i = 0; i < N * N; i++) {
    if (b[i]) continue;
    const x = i % N;
    const y = Math.floor(i / N);
    let near = false;
    for (let dy = -2; dy <= 2 && !near; dy++) for (let dx = -2; dx <= 2 && !near; dx++) if (b[(y + dy) * N + (x + dx)] && x + dx >= 0 && x + dx < N && y + dy >= 0 && y + dy < N) near = true;
    if (!near) continue;
    const atk = lineScore(b, i, 2);
    const def = lineScore(b, i, 1);
    const s = level === 3 ? atk * 1.1 + def : level === 2 ? atk + def * 0.8 : atk * 0.6 + def * 0.35;
    cands.push({ i, s: s * (1 + (rnd() - 0.5) * (level === 1 ? 0.9 : level === 2 ? 0.3 : 0.08)) });
  }
  cands.sort((x, y) => y.s - x.s);
  const pick = level === 1 && cands.length > 2 && rnd() < 0.35 ? cands[1 + Math.floor(rnd() * Math.min(3, cands.length - 1))] : cands[0];
  return pick.i;
}
function levelFor(p) {
  const t = `${p?.summary ?? ""}${p?.speechStyle ?? ""}`;
  if (/好胜|要强|学霸|聪明|冷静|理性|天才|竞技|棋/.test(t)) return 3;
  if (/温柔|随和|宠|让着|笨拙|迷糊|天然/.test(t)) return 1;
  return 2;
}
function chainOk(mode, prev, next, key) {
  const t = next.trim();
  if (!t) return "说点什么吧";
  if (mode === "idiom") {
    if (!/^[一-龥]{4}$/.test(t)) return "成语要四个字";
    if (prev && t[0] !== prev[prev.length - 1]) return `要用「${prev[prev.length - 1]}」开头`;
    return null;
  }
  if (key && !t.includes(key)) return `句子里要有「${key}」字`;
  if (t.length < 4) return "句子太短了";
  return null;
}
function gameOf(a, id) {
  return a.games?.find((g) => g.id === id);
}
function newGame(a, kind, withId, state) {
  a.games ??= [];
  const g = { id: newId("gm"), kind, with: withId, state, log: [], created: Date.now() };
  a.games.unshift(g);
  a.games = a.games.slice(0, 30);
  return g;
}
function userGameResult(a, ctx2, opId, g, result, highlight = "") {
  if (a.ops[opId]) return { ok: true, eventId: a.ops[opId], duplicate: true };
  g.over = result;
  const e = pushEvent(a, ctx2, { type: "game.result", origin: "user", actor: "user", payload: { game: g.id, kind: g.kind, with: g.with, result: result.slice(0, 80), ...highlight ? { highlight: highlight.slice(0, 200) } : {} }, opId });
  return { ok: true, eventId: e.id, duplicate: false };
}
var GAME_RULES = `你在“小手机”的小游戏里扮演一个人物，和{{user}}在手机上一起玩。只输出一个 JSON 对象，不要其他文字。

${SHARED_RULES}

游戏里的额外要求：
- 你就是这个人物本人，用 TA 平时在手机上打字的方式说话，一两句就好。
- 游戏是轻松的事：不要借游戏突然表白、逼问、说出剧情里还没揭晓的秘密；真心话也只说这个人此刻愿意、也能说的程度，可以回避、开玩笑、反问。
- 问题、大冒险和你出的题，都要和两人现在的关系相符，不要越界、不要涉及露骨内容。`;
function recentDm2(a, chat, pid) {
  const lines = a.events.filter((e) => e.type === "dm.send" && !e.payload.group && (e.actor === pid || e.payload.to === pid) && isEventEffective(a, e, chat)).slice(-8).map((e) => `${e.actor === "user" ? "{{user}}" : "TA"}：${String(e.payload.text ?? "").slice(0, 60)}`);
  return lines.join("\n") || "（最近没聊什么）";
}
function buildGamePrompt(a, chat, g, task, format, names2) {
  const p = a.people[g.with];
  const user = [
    `【你扮演的人物】
${p ? `${displayName(a, p.id)}：${p.summary}${p.speechStyle ? `｜说话风格：${p.speechStyle}` : ""}${personNotes(p)}` : "（未知）"}`,
    `【你们最近的聊天】
${recentDm2(a, chat, g.with)}`,
    `【这局${GAME_INFO[g.kind].name}到现在】
${g.log.slice(-16).map((l) => `${l.who === "user" ? "{{user}}" : "TA"}：${l.text}`).join("\n") || "（刚开始）"}`,
    `任务：${task}`,
    `输出格式：${format}`
  ].join("\n\n");
  const sub = (s) => s.replaceAll("{{user}}", names2.user).replaceAll("{{char}}", names2.char);
  return { system: sub(GAME_RULES), user: sub(user) };
}

// src/app.ts
function toDraft(j) {
  const name = String(j?.name ?? "").trim().slice(0, 40);
  if (!name) return null;
  return {
    name,
    summary: String(j.summary ?? "").trim().slice(0, 160),
    speechStyle: String(j.speechStyle ?? "").trim().slice(0, 80),
    signature: String(j.signature ?? "").trim().slice(0, 40),
    ...j.relation ? { relation: String(j.relation).slice(0, 60) } : {},
    ...j.distance ? { distance: String(j.distance).slice(0, 20) } : {},
    ...j.status === "dead" || j.status === "missing" ? { status: j.status } : {},
    ...j.knows === "yes" || j.knows === "no" || j.knows === "unclear" ? { knows: j.knows } : {},
    ...j.note ? { note: String(j.note).slice(0, 40) } : {},
    .../^\d{2}-\d{2}$/.test(String(j.birthday ?? "")) ? { birthday: String(j.birthday) } : {}
  };
}
function parseJson(raw) {
  const t = raw.replace(/```(?:json)?/gi, "");
  const a = t.indexOf("[");
  const o = t.indexOf("{");
  const start2 = a >= 0 && (o < 0 || a < o) ? a : o;
  if (start2 < 0) return null;
  const end = t.lastIndexOf(t[start2] === "[" ? "]" : "}");
  if (end <= start2) return null;
  try {
    return JSON.parse(t.slice(start2, end + 1));
  } catch {
    return null;
  }
}
var TIME_WORDS = /第二天|次日|翌日|隔天|几天后|一周后|几个小时|过了很久|过了一会|傍晚|深夜|半夜|天亮|第二天早上|放学后|下班后|周末/;
var PHONE_WORDS = /手机|消息|微信|短信|私聊|聊天框|发了|回复|打字|屏幕|通知|联系方式|加好友|好友|电话号|号码|未读|拉黑/;
var PhoneApp = class _PhoneApp {
  constructor(settings) {
    this.settings = settings;
  }
  settings;
  store = null;
  coord = null;
  loadError = null;
  status = { kind: "idle" };
  /** 正在等待对方回复的人物 */
  typing = /* @__PURE__ */ new Set();
  listeners = /* @__PURE__ */ new Set();
  pendingInjection = null;
  replyTimers = /* @__PURE__ */ new Map();
  unsub = null;
  /** 距上次正文后更新过了几轮 */
  sinceUpdate = 0;
  // ---------- 订阅 ----------
  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  emit() {
    this.scheduleDeliveryCheck();
    for (const fn of this.listeners) {
      try {
        fn();
      } catch (e) {
        console.error("[stphone]", e);
      }
    }
  }
  setStatus(s) {
    this.status = s;
    this.emit();
  }
  projected = null;
  /** 当前分支看到的存档：被重新生成掉的回复里出现的人物和联系人不显示 */
  get state() {
    const raw = this.store?.state;
    if (!raw) return null;
    const chat = chatView();
    const sig = chat.messages.map((m) => `${m.mid}#${m.swipe}`).join(",");
    if (this.projected?.raw !== raw || this.projected.sig !== sig) this.projected = { raw, sig, view: projectArchive(raw, chat) };
    return this.projected.view;
  }
  chat() {
    return chatView();
  }
  // ---------- 聊天切换 ----------
  loadChat() {
    void refreshLoreMemory();
    this.unsub?.();
    this.store?.dispose();
    this.store = null;
    this.coord = null;
    this.loadError = null;
    this.pendingInjection = null;
    for (const t of this.replyTimers.values()) clearTimeout(t);
    this.replyTimers.clear();
    this.typing.clear();
    setInjection("", this.settings.injectDepth);
    if (!hasChat()) {
      this.emit();
      return;
    }
    const meta = ctx().chatMetadata ?? {};
    const res = loadArchive(meta[META_KEY], integrity());
    if (res.kind === "unsupported") {
      this.loadError = res.reason;
      this.emit();
      return;
    }
    const store = new Store(chatKey(), res.archive, makePersister({ verify: () => this.settings.verifySave }), () => chatView());
    this.store = store;
    const coord = new Coordinator(store, { generate: generateQuiet }, () => chatView(), { limits: DEFAULT_LIMITS, stickers: () => allStickers(this.settings) });
    coord.onBusyChange = (n) => this.setStatus(n > 0 ? { kind: "busy", text: "手机更新中…" } : this.status.kind === "busy" ? { kind: "idle" } : this.status);
    this.coord = coord;
    this.unsub = store.subscribe(() => this.emit());
    this.emit();
  }
  // ---------- 正文前注入 ----------
  onGenerationStarted(type, opts, dryRun) {
    if (dryRun || type === "quiet" || opts?.quiet_prompt || !this.store) return;
    if (!this.settings.inject) {
      setInjection("", this.settings.injectDepth);
      return;
    }
    const inj = buildInjection(this.state, chatView(), { festivals: this.settings.festivals });
    setInjection(inj.text, this.settings.injectDepth);
    this.pendingInjection = { key: this.store.chatKey, ids: inj.newEventIds };
  }
  // ---------- 正文完成后 ----------
  async onMessageReceived(index, type) {
    const store = this.store;
    if (!store) return;
    const anchor = replyAnchor(index);
    if (!anchor) return;
    const pending = this.pendingInjection;
    this.pendingInjection = null;
    if (pending && pending.key === store.chatKey && pending.ids.length) {
      try {
        await store.commit((d) => ({ changed: markCounted(d, pending.ids, anchor), value: null }));
      } catch (e) {
        console.warn("[stphone] 标记已计入失败", e);
      }
    }
    const rawReply = String(messageAt(index)?.mes ?? "");
    void refreshLoreMemory();
    const userInputEarly = lastUserTextBefore(index);
    let parsedChat = 0;
    const lines = ["normal", "swipe", "regenerate", void 0, ""].includes(type) ? chatLines(cleanStory(rawReply)) : [];
    if (lines.length) {
      try {
        parsedChat = await store.commit((d) => {
          const c = { chat: chatView(), source: { kind: "reply", requestId: newId("rq"), anchor }, limits: { ...DEFAULT_LIMITS, maxMessages: 30 }, now: Date.now(), ...userInputEarly !== void 0 ? { userInput: userInputEarly } : {} };
          const props = chatLineProposals(d, c.chat, lines, names());
          if (!props.length) return { changed: false, value: 0 };
          const r = applyProposals(d, props, c);
          const n = r.filter((x) => x.outcome === "committed" || x.outcome === "needs_info").length;
          return { changed: n > 0, value: n };
        });
      } catch (e) {
        console.warn("[stphone] 读取正文里的聊天失败", e);
      }
    }
    try {
      const meta = storyMeta(rawReply);
      const fromVar = mvuClock(index, { time: this.settings.mvuTimePath, place: this.settings.mvuPlacePath, weather: this.settings.mvuWeatherPath });
      const mv = fromVar ?? (meta.time && this.settings.statusTime !== false ? { text: meta.time, ...meta.place ? { place: meta.place.slice(0, 40) } : {} } : null);
      if (mv) {
        await store.commit((d) => {
          const c = { chat: chatView(), source: { kind: "reply", requestId: newId("rq"), anchor }, limits: DEFAULT_LIMITS, now: Date.now() };
          const prev = storyNow(d, c.chat);
          const minutes = parseStoryTime(mv.text, prev.source === "real" ? null : prev.minutes);
          if (minutes === null) return { changed: false, value: null };
          const label = /\d/.test(mv.text) || /[月日点时]/.test(mv.text) ? void 0 : mv.text;
          const e = setClock(d, c, { minutes, source: fromVar ? "mvu" : "story", ...label ? { label } : {}, ...mv.place ? { place: mv.place } : {}, ...mv.weather ? { weather: mv.weather } : {} });
          return { changed: !!e, value: null };
        });
      }
    } catch (e) {
      console.warn("[stphone] 读取 MVU 时间失败", e);
    }
    if (!["normal", "swipe", "regenerate", void 0, ""].includes(type)) return;
    const reply = cleanStory(rawReply);
    const userInput = lastUserTextBefore(index);
    const mode = this.settings.autoUpdate;
    if (mode === "off" || !this.coord) return;
    const mentioned = PHONE_WORDS.test(`${userInput ?? ""}
${reply}`);
    const timePassed = TIME_WORDS.test(reply);
    this.sinceUpdate += 1;
    const waitingStory = [...this.awaiting.values()].some((sc) => this.replyModeOf(sc) === "story");
    if (mode === "mention" && !mentioned && !waitingStory) return;
    if (mode === "smart" && !mentioned && !timePassed && !waitingStory && this.sinceUpdate < Math.max(1, this.settings.updateEvery)) return;
    this.sinceUpdate = 0;
    for (const [k, sc] of [...this.awaiting]) if (this.replyModeOf(sc) === "story") this.awaiting.delete(k);
    const { user, char } = names();
    const source = { kind: "reply", requestId: newId("rq"), anchor };
    const res = await this.coord.submit({
      input: {
        mode: "reply",
        charName: char,
        userName: user,
        lore: loreExcerpt(),
        memory: memoryExcerpt(),
        festivals: this.settings.festivals,
        recentStory: recentStory(index),
        replyText: reply,
        ...parsedChat ? { parsedChat } : {},
        ...userInput !== void 0 ? { userInput } : {}
      },
      source
    });
    this.report(res, "正文后更新");
  }
  report(res, label) {
    if (res.status === "failed") this.setStatus({ kind: "error", text: `${label}失败：${res.error}` });
    else if (res.status === "stale") this.setStatus({ kind: "info", text: `${label}结果已过期，已丢弃` });
    else if (res.status === "empty") this.setStatus(label === "刷新" ? { kind: "info", text: "暂无新内容" } : { kind: "idle" });
    else {
      const n = res.results.filter((r) => r.outcome === "committed").length;
      const pending = res.results.filter((r) => r.outcome === "needs_info").length;
      this.setStatus({ kind: "info", text: n || pending ? `新增 ${n} 条${pending ? `，${pending} 条待确认` : ""}` : "暂无新内容" });
    }
  }
  // ---------- 玩家操作 ----------
  opCtx() {
    return { chat: chatView(), source: { kind: "phone_op", requestId: newId("op"), anchor: opsAnchor() }, limits: DEFAULT_LIMITS, now: Date.now() };
  }
  async op(fn) {
    if (!this.store) return { ok: false, reason: "没有打开的聊天" };
    const c = this.opCtx();
    try {
      return await this.store.commit((d) => {
        const r = fn(d, c);
        return { changed: r.ok && !r.duplicate, value: r };
      });
    } catch (e) {
      return { ok: false, reason: `保存失败：${e.message}` };
    }
  }
  async send(personId, text, opId, kind = "text", opts = {}) {
    const r = await this.op((d, c) => userSendDm(d, c, opId, personId, text, kind, opts));
    if (r.ok && !r.duplicate) this.scheduleReply({ personId });
    return r;
  }
  /** 回应范围：私聊对象、群，或朋友圈 */
  static scopeKey(scope) {
    return scope.personId ?? scope.groupId ?? "moments";
  }
  /** 连续操作时合并：最后一次操作 1.5 秒后才请求对方回应。 */
  /** 等待回复的会话（手动模式或“跟正文一起”模式下，玩家发了消息还没请求回复） */
  awaiting = /* @__PURE__ */ new Map();
  /** 这个会话的回复方式：会话单独设置 > 全局设置 */
  replyModeOf(scope) {
    const id = scope.personId ?? scope.groupId;
    const own = id ? this.settings.convReply[`${chatKey()}|${id}`] : void 0;
    if (own) return own;
    if (!this.settings.autoReply) return "manual";
    return this.settings.replyMode;
  }
  setConvReplyMode(scope, mode) {
    const id = scope.personId ?? scope.groupId;
    if (!id) return;
    const k = `${chatKey()}|${id}`;
    if (mode) this.settings.convReply[k] = mode;
    else delete this.settings.convReply[k];
    saveSettings();
    this.emit();
  }
  /**
   * 玩家在手机上做了事之后，按回复方式请对方回应：
   * 自动：停顿一会儿（可调）再请求，连着发几句会合并成一次；手动：等玩家点“让对方回复”；跟正文一起：等下一段正文后统一更新。
   */
  scheduleReply(scope) {
    const key = _PhoneApp.scopeKey(scope);
    const old = this.replyTimers.get(key);
    if (old) clearTimeout(old);
    const mode = this.replyModeOf(scope);
    if (mode !== "auto") {
      this.awaiting.set(key, scope);
      this.emit();
      return;
    }
    if (!scope.moments) this.typing.add(key);
    this.emit();
    this.replyTimers.set(
      key,
      setTimeout(
        () => {
          this.replyTimers.delete(key);
          void this.requestReply(scope);
        },
        Math.max(1, this.settings.replyDelay || 6) * 1e3
      )
    );
  }
  /** 手动模式：现在就请对方回复 */
  replyNow(scope) {
    const key = _PhoneApp.scopeKey(scope);
    this.awaiting.delete(key);
    const old = this.replyTimers.get(key);
    if (old) clearTimeout(old);
    this.replyTimers.delete(key);
    void this.requestReply(scope);
  }
  scopeInput(scope) {
    return {
      ...scope.personId ? { scopePersonId: scope.personId } : {},
      ...scope.groupId ? { scopeGroupId: scope.groupId } : {},
      ...scope.moments ? { scopeMoments: true } : {}
    };
  }
  async requestReply(scope, extra = {}) {
    if (!this.coord) return;
    const key = _PhoneApp.scopeKey(scope);
    const { user, char } = names();
    const chat = ctx().chat ?? [];
    if (!scope.moments) this.typing.add(key);
    this.emit();
    const res = await this.coord.submit({
      input: {
        mode: "phone_reply",
        charName: char,
        userName: user,
        lore: loreExcerpt(),
        memory: memoryExcerpt(),
        festivals: this.settings.festivals,
        recentStory: recentStory(chat.length),
        ...this.scopeInput(scope),
        ...extra
      },
      source: { kind: "phone_reply", requestId: newId("rq"), anchor: opsAnchor() }
    });
    this.typing.delete(key);
    if (res.status === "empty") return this.setStatus({ kind: "idle" });
    this.report(res, scope.moments ? "朋友圈互动" : "对方回复");
  }
  async refresh(scope = {}) {
    if (!this.coord) return;
    const { user, char } = names();
    const chat = ctx().chat ?? [];
    const key = scope.personId ?? scope.groupId;
    if (key) this.typing.add(key);
    this.setStatus({ kind: "busy", text: "刷新中…" });
    const res = await this.coord.submit({
      input: {
        mode: "refresh",
        charName: char,
        userName: user,
        lore: loreExcerpt(),
        memory: memoryExcerpt(),
        festivals: this.settings.festivals,
        recentStory: recentStory(chat.length),
        ...this.scopeInput(scope)
      },
      source: { kind: "refresh", requestId: newId("rq"), anchor: opsAnchor() }
    });
    if (key) this.typing.delete(key);
    this.report(res, "刷新");
  }
  refreshWait(scope = {}) {
    return this.coord?.refreshWait(Coordinator.scopeOf(this.scopeInput(scope))) ?? 0;
  }
  // ---------- 群聊 ----------
  createGroup(name, members) {
    return this.op((d, c) => userCreateGroup(d, c, newId("op"), name, members));
  }
  async groupSend(groupId, text, opId, kind = "text", opts = {}) {
    const r = await this.op((d, c) => userGroupSend(d, c, opId, groupId, text, kind, opts));
    if (r.ok && !r.duplicate) this.scheduleReply({ groupId });
    return r;
  }
  inviteToGroup(groupId, members) {
    return this.op((d, c) => userInviteToGroup(d, c, newId("op"), groupId, members));
  }
  kickFromGroup(groupId, members) {
    return this.op((d, c) => userKickFromGroup(d, c, newId("op"), groupId, members));
  }
  renameGroup(groupId, name) {
    return this.op((d, c) => userRenameGroup(d, c, newId("op"), groupId, name));
  }
  // ---------- 好友申请 ----------
  async sendFriendRequest(personId, greeting) {
    const r = await this.op((d, c) => userSendFriendRequest(d, c, newId("op"), personId, greeting));
    if (r.ok) this.scheduleReply({ personId });
    return r;
  }
  respondFriendRequest(requestId, accept) {
    return this.op((d, c) => userRespondFriendRequest(d, c, newId("op"), requestId, accept));
  }
  /** 只写一句设定，让模型补全人物资料（名字、设定、说话习惯），结果交给玩家修改后再保存 */
  async completePerson(seed) {
    const { user } = names();
    const system = `你在帮玩家为角色扮演里的手机通讯录补全一个人物。只根据玩家给的一句话和角色设定摘录补全，不要编造与{{user}}的共同经历或确定关系。只输出 JSON：{"name":"姓名或称呼","summary":"一句人物设定（不超过60字）","speechStyle":"说话习惯（不超过40字）"}`.replaceAll("{{user}}", user);
    const prompt = `【角色设定摘录】
${loreExcerpt(1500) || "（无）"}

【玩家给的一句话】
${seed}`;
    try {
      const raw = await generateQuiet({ system, user: prompt, feature: "people" });
      const m = raw.match(/\{[\s\S]*\}/);
      const j = m ? JSON.parse(m[0]) : null;
      if (!j || typeof j !== "object") return "没有得到可用的结果，可以再试一次";
      return { name: String(j.name ?? "").slice(0, 40), summary: String(j.summary ?? "").slice(0, 120), speechStyle: String(j.speechStyle ?? "").slice(0, 80) };
    } catch (e) {
      return `请求失败：${e.message || "已中止"}`;
    }
  }
  leaveGroup(groupId) {
    return this.op((d, c) => userLeaveGroup(d, c, newId("op"), groupId));
  }
  // ---------- 朋友圈 ----------
  async postMoment(text, image, visibility) {
    const r = await this.op((d, c) => userPostMoment(d, c, newId("op"), text, image, visibility));
    if (r.ok && visibility === "all") this.scheduleReply({ moments: true });
    return r;
  }
  toggleLike(postId) {
    return this.op((d, c) => userToggleLike(d, c, newId("op"), postId));
  }
  async comment(postId, text, replyTo) {
    const r = await this.op((d, c) => userComment(d, c, newId("op"), postId, text, replyTo));
    if (r.ok) this.scheduleReply({ moments: true });
    return r;
  }
  // ---------- 钱包与转账 ----------
  initWallet(amount, currency) {
    return this.op((d, c) => userInitWallet(d, c, newId("op"), amount, currency));
  }
  adjustWallet(delta, note) {
    return this.op((d, c) => userAdjustWallet(d, c, newId("op"), delta, note));
  }
  async sendTransfer(personId, amount, note, opId) {
    const r = await this.op((d, c) => userSendTransfer(d, c, opId, personId, amount, note));
    if (r.ok && !r.duplicate) this.scheduleReply({ personId });
    return r;
  }
  confirmTransfer(eventId) {
    return this.op((d, c) => userConfirmTransfer(d, c, eventId));
  }
  respondTransfer(transferId, action) {
    return this.op((d, c) => userRespondTransfer(d, c, newId("op"), transferId, action));
  }
  setBlocked(personId, blocked) {
    return this.op((d, c) => userSetBlocked(d, c, newId("op"), personId, blocked));
  }
  /** 当前角色卡对应的人物；没有就创建（来源记为角色卡） */
  async ensureCharacter() {
    const { char } = names();
    if (!char) return null;
    const fields = (() => {
      try {
        return ctx().getCharacterCardFields?.() ?? {};
      } catch {
        return {};
      }
    })();
    const summary = String(fields.personality || fields.description || "").slice(0, 120);
    let pid = null;
    await this.op((d) => {
      const p = ensureCharacterPerson(d, char, summary);
      pid = p.id;
      return { ok: true, eventId: p.id, duplicate: false };
    });
    return pid;
  }
  async addCharacterContact(mode = "direct", greeting = "") {
    const pid = await this.ensureCharacter();
    if (!pid) return { ok: false, reason: "当前没有角色" };
    return mode === "direct" ? this.addContact(pid) : this.sendFriendRequest(pid, greeting);
  }
  addContact(personId) {
    return this.op((d, c) => userAddContact(d, c, newId("op"), personId));
  }
  async createPerson(input) {
    return this.op((d, c) => {
      const p = userCreatePerson(d, input);
      if (typeof p === "string") return { ok: false, reason: p };
      if (!input.addContact) return { ok: true, eventId: p.id, duplicate: false };
      const r = userAddContact(d, c, newId("op"), p.id);
      if (r.ok && input.remark) userUpdatePerson(d, p.id, { remark: input.remark });
      return r;
    });
  }
  /** 改资料。人设和说话习惯的修改记成一条“手动修改”的人设变化，和剧情里的变化放在同一条时间线上 */
  async updatePerson(personId, patch) {
    const { summary, speechStyle, ...rest } = patch;
    return this.op((d, c) => {
      if (!userUpdatePerson(d, personId, rest)) return { ok: false, reason: "人物不存在" };
      if (summary !== void 0 || speechStyle !== void 0) {
        const r = userEditPersona(d, c, newId("op"), personId, { ...summary !== void 0 ? { summary } : {}, ...speechStyle !== void 0 ? { speechStyle } : {} });
        if (!r.ok && r.reason !== "没有变化") return r;
      }
      return { ok: true, eventId: personId, duplicate: false };
    });
  }
  // ---------- 剧情时间与日历 ----------
  setClock(input) {
    return this.op((d, c) => userSetClock(d, c, newId("op"), input));
  }
  addCalendar(input) {
    return this.op((d, c) => userAddCalendar(d, c, newId("op"), input));
  }
  removeCalendar(itemId) {
    return this.op((d, c) => userRemoveCalendar(d, c, newId("op"), itemId));
  }
  /** 从世界书读取节日（架空世界用），作为每年重复的日历条目存进这个聊天 */
  async importFestivals() {
    let entries = [];
    try {
      entries = await loreEntries();
    } catch {
    }
    const lore = entries.map((e) => `${e.title ? `【${e.title}】` : ""}${e.content.slice(0, 1200)}`).join("\n").slice(0, 12e3);
    const cards = characterCards().map((c) => c.text).join("\n");
    if (!lore && !cards) return "角色卡和世界书里没有内容";
    const system = `从设定里找出这个世界的节日、纪念日和重要日子（不要编造）。日期换算成公历的 MM-DD（设定是架空历法、换算不了时，按设定里的季节给一个合理的 MM-DD，并在 note 写原文写法）。只输出 JSON 数组：[{"title":"节日名","date":"MM-DD","note":"一句说明"}]，最多 20 个；没有就输出 []。`;
    const j = await this.askJson(system, `${cards}
${lore}`);
    if (typeof j === "string") return j;
    const list = (Array.isArray(j) ? j : []).filter((x) => x?.title && /^\d{2}-\d{2}$/.test(String(x.date)));
    let n = 0;
    for (const f of list) {
      const r = await this.addCalendar({ title: String(f.title), date: String(f.date), note: String(f.note ?? ""), kind: "festival", yearly: true });
      if (r.ok) n++;
    }
    return n;
  }
  deletePerson(personId, mode) {
    return this.op((d) => userDeletePerson(d, personId, mode) ? { ok: true, eventId: personId, duplicate: false } : { ok: false, reason: "人物不存在" });
  }
  /** 分享到私聊或群聊：先发分享卡片，再发附言（可选），然后请对方回应 */
  async sendShare(where, share, note = "") {
    const opId = newId("op");
    const r = await this.op((d, c) => where.group ? userGroupSend(d, c, opId, where.group, share.title, "share", { share }) : userSendDm(d, c, opId, where.dm, share.title || "分享", "share", { share }));
    if (!r.ok) return r;
    if (note.trim()) await this.op((d, c) => where.group ? userGroupSend(d, c, newId("op"), where.group, note, "text") : userSendDm(d, c, newId("op"), where.dm, note, "text"));
    this.scheduleReply(where.group ? { groupId: where.group } : { personId: where.dm });
    return r;
  }
  readTimer;
  readPending = /* @__PURE__ */ new Set();
  /** 已读状态合并写入（1 秒内多次只写一次），属于轻量数据，不做保存后的回读确认 */
  async markRead(convId) {
    if (!this.store) return;
    const s = this.store.state;
    if ((s.convs[convId]?.readSeq ?? 0) >= s.seq) return;
    this.readPending.add(convId);
    clearTimeout(this.readTimer);
    this.readTimer = setTimeout(() => {
      const ids = [...this.readPending];
      this.readPending.clear();
      void this.store?.commit((d) => ({ changed: ids.map((id) => markConvRead(d, id)).some(Boolean), value: null }), void 0, { light: true }).catch(() => void 0);
    }, 1e3);
  }
  deleteMessage(eventId) {
    return this.op((d) => userDeleteMessage(d, eventId) ? { ok: true, eventId, duplicate: false } : { ok: false, reason: "无法删除" });
  }
  deleteConversation(convId) {
    return this.op((d) => userDeleteConversation(d, convId) ? { ok: true, eventId: convId, duplicate: false } : { ok: false, reason: "会话不存在" });
  }
  confirmPending(eventId, text) {
    return this.op((d, c) => userConfirmPending(d, eventId, text, c.chat));
  }
  discardPending(eventId) {
    return this.op((d) => userDiscardPending(d, eventId) ? { ok: true, eventId, duplicate: false } : { ok: false, reason: "无法放弃" });
  }
  /** 撤销一条互动。已被正文计入时返回 needsRollback，由界面让玩家选择。 */
  async revoke(eventId, force = false) {
    if (!this.store) return { ok: false, needsRollback: false, reason: "没有打开的聊天" };
    try {
      return await this.store.commit((d) => {
        const r = userRevokeEvents(d, chatView(), [eventId], { force });
        return { changed: r.revoked.length > 0, value: { ok: r.revoked.length > 0, needsRollback: r.needsRollback.length > 0 } };
      });
    } catch (e) {
      return { ok: false, needsRollback: false, reason: e.message };
    }
  }
  // ---------- 聊天细节：撤回、拍一拍、红包 ----------
  recall(eventId) {
    return this.op((d, c) => userRecall(d, c, newId("op"), eventId));
  }
  async pat(where, target) {
    const r = await this.op((d, c) => userPat(d, c, newId("op"), where, target));
    if (r.ok && !r.duplicate && target !== "user") this.scheduleReply(where.group ? { groupId: where.group } : { personId: where.dm });
    return r;
  }
  async sendRedPacket(where, amount, count, mode, note, opId) {
    const r = await this.op((d, c) => userSendRedPacket(d, c, opId, where, amount, count, mode, note));
    if (r.ok && !r.duplicate) this.scheduleReply(where.group ? { groupId: where.group } : { personId: where.dm });
    return r;
  }
  grabRedPacket(packetId) {
    return this.op((d, c) => userGrabRedPacket(d, c, newId("op"), packetId));
  }
  // ---------- 广场 ----------
  /** 正在生成的广场内容（键：模式+对象），界面显示加载中 */
  sqBusy = /* @__PURE__ */ new Set();
  /** 手动模式下，等玩家点“看看反应”的帖子 */
  sqAwaiting = /* @__PURE__ */ new Set();
  square() {
    return squareState(this.state, chatView());
  }
  setSqMe(patch) {
    return this.op((d) => {
      const cur2 = { handle: "", name: "", ...d.sqMe ?? {} };
      const next = { ...cur2 };
      if (patch.name !== void 0) next.name = patch.name.trim().slice(0, 30);
      if (patch.handle !== void 0) next.handle = patch.handle.trim().replace(/^@/, "").replace(/\s+/g, "_").slice(0, 24);
      if (patch.bio !== void 0) next.bio = patch.bio.trim().slice(0, 120);
      if (patch.avatar !== void 0) next.avatar = patch.avatar || void 0;
      if (patch.seenSeq !== void 0) next.seenSeq = patch.seenSeq;
      for (const k of ["locked", "public"]) if (patch[k] !== void 0) next[k] = patch[k];
      if (patch.dmFrom !== void 0) next.dmFrom = patch.dmFrom;
      for (const k of ["muted", "blocked", "mutedWords"]) if (patch[k] !== void 0) next[k] = [...new Set(patch[k].map((x) => x.trim()).filter(Boolean))].slice(0, 200);
      if (!next.avatar) delete next.avatar;
      if (!next.bio) delete next.bio;
      if (!next.name) return { ok: false, reason: "网名不能为空" };
      if (!next.handle) next.handle = `user${Math.random().toString(36).slice(2, 8)}`;
      d.sqMe = next;
      return { ok: true, eventId: "sqme", duplicate: false };
    });
  }
  markSqSeen() {
    const top = this.square().notices[0];
    if (top && (this.state?.sqMe?.seenSeq ?? 0) < top.seq) void this.setSqMe({ seenSeq: top.seq });
  }
  async sqPost(input) {
    const r = await this.op((d, c) => userSqPost(d, c, newId("op"), input));
    if (r.ok && !r.duplicate) this.sqAfterUser({ mode: "react", post: r.eventId });
    return r;
  }
  sqToggle(kind, postId) {
    return this.op((d, c) => userSqToggle(d, c, newId("op"), kind, postId));
  }
  sqFollow(account, follow) {
    return this.op((d, c) => userSqFollow(d, c, newId("op"), account, follow));
  }
  async sqDm(account, text) {
    const r = await this.op((d, c) => userSqDm(d, c, newId("op"), account, text));
    if (r.ok && !r.duplicate) this.sqAfterUser({ mode: "dm", account });
    return r;
  }
  /** 玩家在广场上做了事之后，按回复方式决定什么时候生成别人的反应 */
  sqAfterUser(job) {
    const key = `sq:${job.mode}:${job.post ?? job.account ?? ""}`;
    const mode = this.settings.autoReply ? this.settings.replyMode : "manual";
    if (mode !== "auto") {
      if (job.post) this.sqAwaiting.add(job.post);
      if (job.account) this.sqAwaiting.add(job.account);
      this.emit();
      return;
    }
    const old = this.replyTimers.get(key);
    if (old) clearTimeout(old);
    this.sqBusy.add(key);
    this.emit();
    this.replyTimers.set(
      key,
      setTimeout(
        () => {
          this.replyTimers.delete(key);
          void this.sqGenerate(job.mode, job, true);
        },
        Math.max(1, this.settings.replyDelay || 6) * 1e3
      )
    );
  }
  sqBusyKey(mode, target = "") {
    return `sq:${mode}:${target}`;
  }
  /** 生成广场内容：首页、热搜、话题、账号主页、反应、私信回复 */
  async sqGenerate(mode, opts = {}, quiet = false) {
    if (!this.coord) return;
    const target = opts.post ?? opts.account ?? opts.tag ?? "";
    const key = this.sqBusyKey(mode, target);
    if (opts.post) this.sqAwaiting.delete(opts.post);
    if (opts.account) this.sqAwaiting.delete(opts.account);
    this.sqBusy.add(key);
    if (!quiet) this.setStatus({ kind: "busy", text: "广场加载中…" });
    else this.emit();
    const { user, char } = names();
    const chat = ctx().chat ?? [];
    const sqInput = { mode, charName: char, userName: user, lore: loreExcerpt(), memory: memoryExcerpt(), recentStory: recentStory(chat.length), foreign: this.settings.square.foreign, batch: this.settings.square.batch, ...opts };
    const res = await this.coord.submit({
      input: { mode: "phone_reply", charName: char, userName: user, lore: "", recentStory: [] },
      source: { kind: mode === "react" || mode === "dm" ? "phone_reply" : "refresh", requestId: newId("rq"), anchor: opsAnchor() },
      prompt: (a, c) => buildSquarePrompt(a, c, sqInput),
      key,
      feature: "square"
    });
    this.sqBusy.delete(key);
    if (quiet && res.status === "empty") return this.setStatus({ kind: "idle" });
    this.report(res, "广场");
  }
  // ---------- 商店 ----------
  shopBusy = /* @__PURE__ */ new Set();
  shop() {
    return shopState(this.state, chatView());
  }
  shopBusyKey(mode, target = "") {
    return `shop:${mode}:${target}`;
  }
  async shopGenerate(mode, opts = {}) {
    if (!this.coord) return;
    const key = this.shopBusyKey(mode, opts.query ?? opts.person ?? opts.category ?? "");
    if (this.shopBusy.has(key)) return;
    this.shopBusy.add(key);
    this.setStatus({ kind: "busy", text: "商店加载中…" });
    const { user, char } = names();
    const chat = ctx().chat ?? [];
    const input = { mode, charName: char, userName: user, lore: loreExcerpt(), memory: memoryExcerpt(), recentStory: recentStory(chat.length), ...opts };
    const res = await this.coord.submit({
      input: { mode: "phone_reply", charName: char, userName: user, lore: "", recentStory: [] },
      source: { kind: "refresh", requestId: newId("rq"), anchor: opsAnchor() },
      prompt: (a, c) => buildShopPrompt(a, c, input),
      key,
      feature: "shop"
    });
    this.shopBusy.delete(key);
    this.report(res, "商店");
  }
  /** 购物车、地址、搜索记录：不算剧情，直接改存档 */
  local(fn) {
    return this.op((d) => {
      fn(d);
      return { ok: true, eventId: "shop", duplicate: false };
    });
  }
  cartAdd(item, qty, option) {
    return this.local((d) => cartAdd(d, item, qty, option));
  }
  cartUpdate(lineId, patch) {
    return this.local((d) => {
      const cart = cartOf(d);
      const i = cart.findIndex((c) => c.id === lineId);
      if (i < 0) return;
      if (patch.remove) cart.splice(i, 1);
      else {
        if (patch.qty !== void 0) cart[i].qty = Math.max(1, Math.min(99, patch.qty));
        if (patch.picked !== void 0) cart[i].picked = patch.picked;
      }
    });
  }
  setShopAddress(address) {
    return this.local((d) => {
      cartOf(d);
      d.shop.address = address.trim().slice(0, 80);
    });
  }
  addSearchHistory(q) {
    return this.local((d) => {
      cartOf(d);
      d.shop.history = [q, ...(d.shop.history ?? []).filter((x) => x !== q)].slice(0, 12);
    });
  }
  setShopImage(itemId, v) {
    return this.local((d) => {
      cartOf(d);
      d.shop.images ??= {};
      if (v) d.shop.images[itemId] = v;
      else delete d.shop.images[itemId];
    });
  }
  clearSearchHistory() {
    return this.local((d) => {
      cartOf(d);
      d.shop.history = [];
    });
  }
  async shopOrder(input, cartLines = []) {
    const r = await this.op((d, c) => {
      const res = userOrder(d, c, newId("op"), input, walletState(d, c.chat).available);
      if (res.ok && cartLines.length) d.shop.cart = cartOf(d).filter((x) => !cartLines.includes(x.id));
      return res;
    });
    return r;
  }
  shopRefund(orderId, reason) {
    return this.op((d, c) => userRefund(d, c, newId("op"), orderId, reason));
  }
  shopReview(orderId, item, stars2, text) {
    return this.op((d, c) => userReview(d, c, newId("op"), orderId, item, stars2, text));
  }
  deliveryTimer;
  scheduleDeliveryCheck() {
    if (this.deliveryTimer || !this.state) return;
    this.deliveryTimer = setTimeout(() => {
      this.deliveryTimer = void 0;
      void this.checkDeliveries();
    }, 300);
  }
  /** 礼物按剧情时间送到后：请收礼人回应一次（按回复方式） */
  async checkDeliveries() {
    const s = this.state;
    if (!s || !this.store) return;
    if (callState(s, chatView()).expired.some((r) => !this.ringTried.has(r.ringId))) return void await this.expireRings();
    const st = shopState(s, chatView());
    const done = new Set(s.shop?.notified ?? []);
    const fresh = st.orders.filter((o) => o.to !== "user" && o.stage === "delivered" && !o.refunded && !done.has(o.id) && this.state.people[o.to] && st.now - (o.at + o.span) < 3 * 1440);
    const ms = mailState(s, chatView());
    const mailOut = ms.mails.filter((m) => m.from === "user" && m.delivered && !done.has(m.id) && ms.now - m.arrive < 3 * 1440 && s.people[m.to]);
    const mailExt = ms.mails.filter((m) => m.from === "user" && m.to === "ext" && m.delivered && !done.has(m.id) && ms.now - m.arrive < 3 * 1440);
    const mailIn = ms.mails.filter((m) => m.to === "user" && m.delivered && !done.has(m.id) && ms.now - m.arrive < 3 * 1440);
    const got = st.received.filter((g) => g.stage === "delivered" && !done.has(g.id) && st.now - (g.at + g.span) < 3 * 1440);
    if (!fresh.length && !got.length && !mailOut.length && !mailIn.length && !mailExt.length) return;
    await this.local((d) => {
      cartOf(d);
      d.shop.notified = [.../* @__PURE__ */ new Set([...d.shop.notified, ...fresh.map((o) => o.id), ...got.map((g) => g.id), ...mailOut.map((m) => m.id), ...mailIn.map((m) => m.id), ...mailExt.map((m) => m.id)])].slice(-300);
    });
    const tell = mailIn.filter((m) => m.from !== "ext" || m.replyTo);
    if (tell.length) this.setStatus({ kind: "info", text: `收到 ${tell.length === 1 ? `${mailPartyName(tell[0], "from", (id) => s.people[id]?.name ?? "有人")}的${tell[0].style === "email" ? "邮件" : "信"}` : `${tell.length} 封信`}，在“信件”里看看` });
    for (const m of mailExt) setTimeout(() => void this.extMailReply(m), Math.max(1, this.settings.replyDelay || 6) * 1e3);
    for (const m of mailOut) {
      const scope = { personId: m.to };
      const mode = this.replyModeOf(scope);
      if (mode === "story") continue;
      if (mode === "manual") {
        this.awaiting.set(_PhoneApp.scopeKey(scope), scope);
        continue;
      }
      setTimeout(() => void this.requestReply(scope, { mailArrived: { id: m.eventId, style: m.style, text: `${m.subject ? `主题：${m.subject}
` : ""}${m.body}` } }), Math.max(1, this.settings.replyDelay || 6) * 1e3);
    }
    if (got.length) this.setStatus({ kind: "info", text: got.length === 1 ? `${got[0].anonymous ? "有人" : s.people[got[0].from]?.name ?? "有人"}送你的「${got[0].name}」到了，去商店 → 订单 → 收到的礼物 看看` : `${got.length} 份别人送你的礼物到了` });
    if (!fresh.length) return;
    for (const o of fresh) {
      const scope = { personId: o.to };
      const mode = this.replyModeOf(scope);
      if (mode === "story") continue;
      if (mode === "manual") {
        this.awaiting.set(_PhoneApp.scopeKey(scope), scope);
        continue;
      }
      const text = describeOrder(s, o, (id) => s.people[id]?.name ?? "", st.now);
      setTimeout(() => void this.requestReply(scope, { giftArrived: text }), Math.max(1, this.settings.replyDelay || 6) * 1e3);
    }
    this.setStatus({ kind: "info", text: `${fresh.length} 份礼物已送达` });
  }
  /** 按人设给某人排一份课表 / 排班（每周重复），写进日历 */
  async generateSchedule(personId, weekStart) {
    const p = this.state?.people[personId];
    if (!p) return "人物不存在";
    const system = '你帮忙给一个角色排每周固定的课表或工作排班。只输出 JSON 数组，不要其他文字。每项：{"title":"课程或班次名","kind":"class 或 shift","weekday":1-7（1 是周一）,"start":"HH:mm","end":"HH:mm","place":"可选"}。按角色的身份（学生 / 上班族 / 其他）和世界观来排，合理、不要排满，课间和午休留空；不知道身份就返回空数组。';
    const user = `【世界观和角色设定】
${loreExcerpt(1500)}

【这个人】
${p.name}：${p.summary}`;
    const list = await this.askJson(system, user, "live");
    if (typeof list === "string") return list;
    if (!Array.isArray(list) || !list.length) return "模型没有排出来（可能不知道 TA 的身份），可以手动添加";
    let n = 0;
    for (const x of list.slice(0, 40)) {
      const wd = Math.max(1, Math.min(7, Number(x?.weekday) || 1));
      const d = parts(weekStart + (wd - 1) * 1440);
      const date = `${d.y}-${String(d.m).padStart(2, "0")}-${String(d.d).padStart(2, "0")}`;
      const r = await this.addCalendar({ title: String(x?.title ?? ""), date, time: String(x?.start ?? ""), end: String(x?.end ?? ""), place: String(x?.place ?? ""), kind: x?.kind === "shift" ? "shift" : "class", repeat: "weekly", owner: personId });
      if (r.ok) n++;
    }
    return n || "排出来的格式不对，可以再试一次或手动添加";
  }
  // ---------- 记账（手动记的手机外花销） ----------
  async addBill(amountText, kind, cat, note, alsoWallet) {
    const cents = parseAmount(amountText);
    if (cents === null) return { ok: false, reason: "金额格式不对，例如 12.5" };
    const amount = kind === "out" ? -cents : cents;
    if (alsoWallet) {
      const r = await this.adjustWallet(`${amount < 0 ? "-" : ""}${(cents / 100).toFixed(2)}`, `记账·${note.trim() || cat}`);
      if (!r.ok) return r;
    }
    const at = this.state ? storyNow(this.state, chatView()).minutes : Math.floor(Date.now() / 6e4);
    return this.op((d) => {
      d.bills ??= { items: [] };
      d.bills.items.unshift({ id: newId("bl"), amount, cat, note: note.trim().slice(0, 40), at, ...alsoWallet ? { wallet: true } : {} });
      d.bills.items = d.bills.items.slice(0, 2e3);
      return { ok: true, eventId: "bill", duplicate: false };
    });
  }
  removeBill(id) {
    return this.op((d) => {
      if (d.bills) d.bills.items = d.bills.items.filter((b) => b.id !== id);
      return { ok: true, eventId: "bill", duplicate: false };
    });
  }
  setBudget(text) {
    return this.op((d) => {
      d.bills ??= { items: [] };
      const c = text.trim() ? parseAmount(text) : null;
      if (text.trim() && c === null) return { ok: false, reason: "金额格式不对" };
      if (c) d.bills.budget = c;
      else delete d.bills.budget;
      return { ok: true, eventId: "bill", duplicate: false };
    });
  }
  // ---------- 信件 / 邮件 ----------
  mails() {
    return mailState(this.state, chatView());
  }
  sendMail(input) {
    return this.op((d, c) => userSendMail(d, c, newId("op"), input));
  }
  mailBusy = false;
  /** 收邮件：学校、公司、平台、国外的人这些外部来信（0~3 封，可能没有） */
  async fetchMail() {
    if (!this.coord || this.mailBusy) return;
    this.mailBusy = true;
    this.setStatus({ kind: "busy", text: "正在收取邮件…" });
    const res = await this.submitMail({ mode: "inbox" }, "mail:inbox");
    this.mailBusy = false;
    if (res.status === "empty") return this.setStatus({ kind: "info", text: "没有新邮件" });
    this.report(res, "收邮件");
  }
  submitMail(extra, key) {
    const { user, char } = names();
    const chat = ctx().chat ?? [];
    const input = { charName: char, userName: user, lore: loreExcerpt(), persona: personaText(), recentStory: recentStory(chat.length), ...extra };
    return this.coord.submit({
      input: { mode: "phone_reply", charName: char, userName: user, lore: "", recentStory: [] },
      source: { kind: extra.mode === "reply" ? "phone_reply" : "refresh", requestId: newId("rq"), anchor: opsAnchor() },
      prompt: (a, c) => buildMailPrompt(a, c, input),
      key,
      feature: "live"
    });
  }
  /** 写给外部的邮件送到后：对方（机构或个人）可能回信 */
  async extMailReply(m) {
    if (!this.coord) return;
    const res = await this.submitMail({ mode: "reply", mail: m }, `mail:reply:${m.id}`);
    if (res.status === "empty") return;
    this.report(res, "回信");
  }
  markMailRead(id) {
    if (this.state?.mailRead?.includes(id)) return;
    void this.op((d) => {
      d.mailRead = [...d.mailRead ?? [], id].slice(-500);
      return { ok: true, eventId: "mail", duplicate: false };
    });
  }
  // ---------- 电话 ----------
  calls() {
    return callState(this.state, chatView());
  }
  callBlocker(pid) {
    return this.state ? callBlocker(this.state, pid) : "先在酒馆里打开一个聊天";
  }
  /** 电话里请人物说话：pickup 决定接不接，talk 接着聊 */
  async callAsk(input) {
    if (!this.state) return "先在酒馆里打开一个聊天";
    const chat = ctx().chat ?? [];
    const prompt = buildCallPrompt(this.state, chatView(), { ...input, recentStory: recentStory(chat.length), names: names() });
    const j = await this.askJson(prompt.system, prompt.user, "live");
    return typeof j === "string" ? j : j && typeof j === "object" && !Array.isArray(j) ? j : "没有得到可用的结果";
  }
  /** 挂断后记通话记录；{{user}} 打过去没接到时，按回复方式请对方回应（回电、发消息或不理） */
  async logCall(input) {
    const r = await this.op((d, c) => userCallLog(d, c, newId("op"), input));
    if (r.ok && !r.duplicate && input.caller === "user" && input.result === "missed") {
      const scope = { personId: input.with };
      const mode = this.replyModeOf(scope);
      if (mode === "manual") this.awaiting.set(_PhoneApp.scopeKey(scope), scope);
      else if (mode === "auto") {
        const vm = input.voicemail?.text ? `{{user}} 留了言：“${input.voicemail.text}”` : "{{user}} 没有留言。";
        setTimeout(() => void this.requestReply(scope, { callMissed: vm }), Math.max(1, this.settings.replyDelay || 6) * 1e3);
      }
    }
    return r;
  }
  ringTried = /* @__PURE__ */ new Set();
  /** 界面接管了这个来电（接听 / 拒接中），不要再自动记成未接 */
  claimRing(id) {
    if (this.ringTried.has(id)) return false;
    this.ringTried.add(id);
    return true;
  }
  /** 响过没人接的来电：记成未接（带对方的留言） */
  async expireRings() {
    if (!this.state) return;
    const expired = this.calls().expired.filter((r) => !this.ringTried.has(r.ringId));
    for (const r of expired) this.ringTried.add(r.ringId);
    for (const r of expired) await this.logCall({ caller: r.from, with: r.from, kind: r.kind, result: "missed", secs: 0, lines: [], ring: r.ringId, ...r.voicemail ? { voicemail: { who: "them", text: r.voicemail } } : {} });
  }
  /** 未接来电数（没看过的） */
  missedCalls() {
    if (!this.state) return 0;
    const seen = this.state.callSeen ?? 0;
    return this.calls().calls.filter((c) => c.caller !== "user" && c.result !== "done" && c.seq > seen).length;
  }
  markCallsSeen() {
    const s = this.state;
    if (!s || s.seq === s.callSeen || !this.missedCalls()) return;
    void this.op((d) => {
      d.callSeen = d.seq;
      return { ok: true, eventId: "call", duplicate: false };
    });
  }
  // ---------- 约会（匿名） ----------
  datingBusy = /* @__PURE__ */ new Set();
  datingSet(fn) {
    return this.op((d) => {
      fn(datingOf(d));
      return { ok: true, eventId: "dating", duplicate: false };
    });
  }
  /** 刷新附近的人：一次 6~8 个 */
  async datingGenerate() {
    if (!this.state || this.datingBusy.has("gen")) return null;
    if (!this.state.dating?.me) return "先建一个匿名资料";
    this.datingBusy.add("gen");
    this.emit();
    const p = buildProfilesPrompt(this.state, chatView(), names(), loreExcerpt(1200));
    const j = await this.askJson(p.system, p.user, "live");
    this.datingBusy.delete("gen");
    if (typeof j === "string") {
      this.emit();
      return j;
    }
    let n = 0;
    await this.datingSet((d) => {
      const list = cleanProfiles(this.state, j);
      n = list.length;
      d.profiles.push(...list);
      const keep = new Set(d.matches.map((m) => m.id));
      d.profiles = d.profiles.filter((x, i, all) => keep.has(x.id) || i >= all.length - 120);
    });
    return n ? null : "这次没刷到合适的人，再试一次";
  }
  async datingSwipe(id, kind) {
    let matched = false;
    await this.datingSet((d) => matched = swipe(d, id, kind));
    const p = this.state?.dating?.profiles.find((x) => x.id === id);
    if (matched && p && (p.likedMe || p.interest > 0.55) && Math.random() < 0.6) setTimeout(() => void this.datingReply(id), 4e3 + Math.random() * 6e3);
    return matched;
  }
  async datingSend(id, text) {
    const t = text.trim().slice(0, 500);
    if (!t) return { ok: false, reason: "说点什么吧" };
    const r = await this.datingSet((d) => {
      const m = d.matches.find((x) => x.id === id);
      if (m && !m.ended) {
        m.msgs.push({ who: "me", text: t, at: Date.now() });
        m.read = m.msgs.length;
      }
    });
    clearTimeout(this.datingTimers.get(id));
    this.datingTimers.set(id, setTimeout(() => void this.datingReply(id), Math.max(2, this.settings.replyDelay || 6) * 1e3));
    return r;
  }
  datingTimers = /* @__PURE__ */ new Map();
  async datingReply(id) {
    if (!this.state || this.datingBusy.has(id)) return;
    const prompt = buildDatingChatPrompt(this.state, chatView(), id, names());
    const m = this.state.dating?.matches.find((x) => x.id === id);
    if (!prompt || !m || m.ended) return;
    this.datingBusy.add(id);
    this.emit();
    const j = await this.askJson(prompt.system, prompt.user, "live");
    this.datingBusy.delete(id);
    if (typeof j === "string" || !j) return this.emit();
    const msgs = (Array.isArray(j.msgs) ? j.msgs : j.msg ? [j.msg] : []).map((x) => cleanSpoken(String(x ?? ""))).filter(Boolean).slice(0, 3);
    await this.datingSet((d) => {
      const mm = d.matches.find((x) => x.id === id);
      if (!mm || mm.ended) return;
      for (const t of msgs) mm.msgs.push({ who: "them", text: t, at: Date.now() });
      if (j.unmatch === true) mm.ended = "them";
    });
  }
  // ---------- 小游戏 ----------
  startGame(kind, withId, state) {
    return this.op((d) => {
      if (!d.people[withId]) return { ok: false, reason: "人物不存在" };
      const g = newGame(d, kind, withId, state);
      return { ok: true, eventId: g.id, duplicate: false };
    });
  }
  gameUpdate(id, fn) {
    return this.op((d) => {
      const g = gameOf(d, id);
      if (!g) return { ok: false, reason: "对局不存在" };
      fn(g);
      return { ok: true, eventId: id, duplicate: false };
    });
  }
  deleteGame(id) {
    return this.op((d) => {
      d.games = (d.games ?? []).filter((g) => g.id !== id);
      return { ok: true, eventId: id, duplicate: false };
    });
  }
  /** 让人物在游戏里说话 / 出题；返回解析后的 JSON，失败返回中文原因 */
  async gameAsk(id, task, format) {
    const g = this.state ? gameOf(this.state, id) : void 0;
    if (!g) return "对局不存在";
    const { user, char } = names();
    const prompt = buildGamePrompt(this.state, chatView(), g, task, format, { user, char });
    const j = await this.askJson(prompt.system, prompt.user, "live");
    return typeof j === "string" ? j : j && typeof j === "object" ? j : "没有得到可用的结果";
  }
  endGame(id, result, highlight = "") {
    return this.op((d, c) => {
      const g = gameOf(d, id);
      if (!g) return { ok: false, reason: "对局不存在" };
      if (g.over) return { ok: true, eventId: id, duplicate: true };
      return userGameResult(d, c, newId("op"), g, result, highlight);
    });
  }
  // ---------- “不像 TA”：记下注意事项，以后生成都会带上 ----------
  addDont(personId, text) {
    return this.op((d) => {
      const p = d.people[personId];
      if (!p) return { ok: false, reason: "人物不存在" };
      const t = text.trim().slice(0, 60);
      if (!t) return { ok: false, reason: "写一句原因吧" };
      p.donts = [.../* @__PURE__ */ new Set([...p.donts ?? [], t])].slice(-20);
      return { ok: true, eventId: personId, duplicate: false };
    });
  }
  removeDont(personId, text) {
    return this.op((d) => {
      const p = d.people[personId];
      if (!p) return { ok: false, reason: "人物不存在" };
      p.donts = (p.donts ?? []).filter((x) => x !== text);
      return { ok: true, eventId: personId, duplicate: false };
    });
  }
  // ---------- 收藏、备忘录（不算剧情，存在这个聊天的存档里） ----------
  addFav(f) {
    return this.op((d) => {
      d.favs ??= [];
      if (f.ref && d.favs.some((x) => x.kind === f.kind && x.ref === f.ref && x.desc === f.desc)) return { ok: false, reason: "已经收藏过了" };
      d.favs.unshift({ ...f, title: f.title.slice(0, 80), desc: f.desc.slice(0, 1500), id: newId("fv"), at: Date.now() });
      d.favs = d.favs.slice(0, 500);
      return { ok: true, eventId: "fav", duplicate: false };
    });
  }
  removeFav(id) {
    return this.op((d) => {
      d.favs = (d.favs ?? []).filter((x) => x.id !== id);
      return { ok: true, eventId: "fav", duplicate: false };
    });
  }
  saveNote(n) {
    return this.op((d) => {
      d.notes ??= [];
      const now2 = Date.now();
      const title = n.title.trim().slice(0, 60);
      const text = n.text.slice(0, 2e4);
      if (!title && !text.trim()) return { ok: false, reason: "备忘录是空的" };
      const cur2 = n.id ? d.notes.find((x) => x.id === n.id) : void 0;
      if (cur2) Object.assign(cur2, { title, text, updated: now2, ...n.pinned !== void 0 ? { pinned: n.pinned } : {} });
      else d.notes.unshift({ id: n.id ?? newId("nt"), title, text, ...n.pinned ? { pinned: true } : {}, created: now2, updated: now2 });
      return { ok: true, eventId: cur2?.id ?? d.notes[0].id, duplicate: false };
    });
  }
  deleteNote(id) {
    return this.op((d) => {
      d.notes = (d.notes ?? []).filter((x) => x.id !== id);
      return { ok: true, eventId: "note", duplicate: false };
    });
  }
  // ---------- 我的资料 ----------
  setMe(patch) {
    return this.op((d) => {
      const me = { ...d.me ?? {} };
      for (const [k, v] of Object.entries(patch)) {
        if (v) me[k] = k === "signature" ? v.trim().slice(0, 60) : k === "nickname" ? v.trim().slice(0, 40) : v;
        else delete me[k];
      }
      d.me = me;
      return { ok: true, eventId: "me", duplicate: false };
    });
  }
  // ---------- 人物：导入、生成、摇一摇 ----------
  async askJson(system, user, feature = "people") {
    try {
      const raw = await generateQuiet({ system, user, feature });
      const j = parseJson(raw);
      return j ?? "没有得到可用的结果，可以再试一次";
    } catch (e) {
      return `请求失败：${e.message || "已中止"}`;
    }
  }
  knownNames() {
    const s = this.state;
    return s ? Object.values(s.people).map((p) => p.name).join("、") || "（无）" : "（无）";
  }
  /**
   * 从角色卡和世界书里找出具体人物（不是卡名或世界名）。
   * 返回草稿列表，由玩家勾选后再导入。
   */
  async extractCharacters() {
    const { user } = names();
    const cards = characterCards();
    let entries = [];
    try {
      const all = (await loreEntries()).filter((e) => !isFormatEntry(e));
      entries = [...all.filter((e) => !isMemoryEntry(e)), ...all.filter((e) => isMemoryEntry(e))];
    } catch (e) {
      console.warn("[stphone] 读取世界书失败", e);
    }
    const budget = 14e3;
    let lore = "";
    for (const e of entries) {
      const piece = `《${e.book}》${e.title ? `【${e.title}】` : ""}${e.keys.length ? `（关键词：${e.keys.slice(0, 6).join("、")}）` : ""}
${e.content.slice(0, 1500)}

`;
      if (lore.length + piece.length > budget) break;
      lore += piece;
    }
    if (!cards.some((c) => c.text) && !lore) return "当前角色卡和世界书里没有可读取的内容";
    const system = `你在整理角色扮演里出现的具体人物，用来建立{{user}}手机里的通讯录。
规则：
1. 只列出有名有姓（或有固定称呼）的具体人物。角色卡的名字可能是作品名、世界名或“多人卡”的标题，不是人名时不要列出它。
2. 不要列出 {{user}} 本人（{{user}} 的名字是「${user}」）。
3. 资料里没写的内容不要编造；summary 用资料里的身份、性格概括（不超过 60 字），speechStyle 写说话特点（资料没有就留空），signature 写一句符合人设的个性签名（可以留空），relation 写资料里明确的与 {{user}} 的关系（没有就留空）。
4. 已经在通讯录里的人不要重复：${this.knownNames()}
5. status：这个人在当前剧情时间点的状态——"alive"（在世、能联系）、"dead"（已故）、"missing"（失踪、下落不明、被囚禁等联系不上）。资料里明确写了死亡或失踪才用 dead / missing。死后复活、以别的形式回来、正在剧情里活动的人按现在的状态算（通常是 alive），但别人不一定知道 TA 回来了，写进 note。
6. knows：按设定 {{user}} 现在认不认识这个人——"yes"（明确认识，例如同学、同事、家人、朋友）、"no"（明确不认识，或只是 {{char}} 的亲友而 {{user}} 没见过）、"unclear"（资料没交代）。不要因为人物出现在世界书里就当成认识。
7. note：一句话说明 status 和 knows 的依据（不超过 30 字）。
8. birthday：资料里明确写了生日才填，格式 MM-DD，否则留空。
只输出 JSON 数组：[{"name":"","summary":"","speechStyle":"","signature":"","relation":"","status":"alive","knows":"yes","note":"","birthday":""}]，最多 24 人。`.replaceAll("{{user}}", user);
    const prompt = [
      ...cards.map((c) => `【角色卡「${c.name}」】
${c.text}`),
      lore ? `【世界书】
${lore}` : "",
      personaText() ? `【{{user}} 人设】
${personaText()}`.replaceAll("{{user}}", user) : ""
    ].filter(Boolean).join("\n\n");
    const j = await this.askJson(system, prompt);
    if (typeof j === "string") return j;
    const arr = Array.isArray(j) ? j : Array.isArray(j?.people) ? j.people : [];
    const names2 = new Set(Object.values(this.state?.people ?? {}).map((p) => p.name));
    const list = arr.map(toDraft).filter((x) => !!x && x.name !== user && !names2.has(x.name));
    return { list, books: new Set(entries.map((e) => e.book)).size };
  }
  /** 按提示生成符合世界观的新人物（不写成与 {{user}} 已有的关系） */
  async generatePeople(hint, count = 1) {
    const { user } = names();
    const n = Math.max(1, Math.min(5, count));
    const system = `你在为角色扮演生成${n}个新的配角（NPC），会出现在{{user}}的手机通讯录里。
要求：符合下面的世界观和时代背景；名字自然、不与已有人物重名（已有：${this.knownNames()}）；不要编造与{{user}}的共同经历或确定关系。
只输出 JSON 数组：[{"name":"姓名","summary":"身份与性格（不超过60字）","speechStyle":"说话习惯（不超过30字）","signature":"个性签名（不超过20字）"}]`.replaceAll("{{user}}", user);
    const prompt = `【世界观与角色设定摘录】
${loreExcerpt(2500) || "（无）"}

【玩家的要求】
${hint.trim() || "随意，符合世界观即可"}`;
    const j = await this.askJson(system, prompt);
    if (typeof j === "string") return j;
    const arr = Array.isArray(j) ? j : [j];
    const list = arr.map(toDraft).filter((x) => !!x);
    return list.length ? list.slice(0, n) : "没有得到可用的结果，可以再试一次";
  }
  /** 摇一摇：一个此刻也在摇手机的陌生人 */
  async shake() {
    const { user } = names();
    const system = `你在模拟手机“摇一摇”：找到一个此刻也在摇手机、离{{user}}不远的陌生人。
要求：符合世界观、时代和{{user}}当前所在场景；是陌生人，不是已有人物（已有：${this.knownNames()}）；不编造与{{user}}的过往。
只输出 JSON：{"name":"昵称或名字","summary":"一眼能看出的身份与性格（不超过50字）","speechStyle":"说话习惯（不超过30字）","signature":"个性签名（不超过20字）","distance":"距离，如 320米"}`.replaceAll("{{user}}", user);
    const story = recentStory((ctx().chat ?? []).length, 3, 400).map((m) => `${m.speaker}：${m.text}`).join("\n");
    const j = await this.askJson(system, `【世界观摘录】
${loreExcerpt(1500) || "（无）"}

【最近剧情】
${story || "（无）"}`);
    if (typeof j === "string") return j;
    return toDraft(Array.isArray(j) ? j[0] : j) ?? "没有摇到人，再试一次吧";
  }
  /** 批量导入人物：直接加为联系人，或只记为“认识的人” */
  /** 已故 / 失踪的人只存资料；不认识的人只存资料（之后可以在资料卡发好友申请） */
  async importPeople(list, source, addContact) {
    return this.op((d, c) => {
      let last = "";
      for (const p of list) {
        const person = userCreatePerson(d, { name: p.name, summary: p.summary, speechStyle: p.speechStyle, signature: p.signature, source, ...p.status ? { status: p.status } : {} });
        if (typeof person === "string") continue;
        last = person.id;
        if (p.birthday) person.birthday = p.birthday;
        if (addContact && !p.status && p.knows !== "no" && p.knows !== "unclear") userAddContact(d, c, newId("op"), person.id);
      }
      return last ? { ok: true, eventId: last, duplicate: false } : { ok: false, reason: "没有可导入的人物" };
    });
  }
  people() {
    return Object.values(this.store?.state.people ?? {});
  }
};

// src/ui/dom.ts
function h(tag, attrs = null, ...children) {
  const el2 = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === void 0 || v === null || v === false) continue;
      if (k === "class") el2.className = String(v);
      else if (k === "style") {
        if (typeof v === "string") el2.setAttribute("style", v);
        else for (const [sk, sv] of Object.entries(v)) sk.startsWith("--") ? el2.style.setProperty(sk, sv) : el2.style[sk] = sv;
      } else if (k === "dataset") Object.assign(el2.dataset, v);
      else if (k === "value") el2.value = String(v);
      else if (k.startsWith("on") && typeof v === "function") el2.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k in el2 && typeof v !== "string") el2[k] = v;
      else el2.setAttribute(k, v === true ? "" : String(v));
    }
  }
  for (const c of children.flat()) {
    if (c === null || c === void 0 || c === false) continue;
    el2.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el2;
}
var SVG_NS = "http://www.w3.org/2000/svg";
function icon(name, size = 22) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.8");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  for (const d of ICONS[name]) {
    const p = document.createElementNS(SVG_NS, "path");
    p.setAttribute("d", d);
    svg.append(p);
  }
  return svg;
}
var ICONS = {
  chat: ["M4 5h16v11H9l-5 4z"],
  person: ["M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z", "M4 20c1.5-4 4.5-6 8-6s6.5 2 8 6"],
  gear: ["M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", "M19 12l2-1-1-3-2 .2-1.4-1.4.2-2-3-1-1 2h-2l-1-2-3 1 .2 2L5.6 7.2 3.6 7l-1 3 2 1v2l-2 1 1 3 2-.2 1.4 1.4-.2 2 3 1 1-2h2l1 2 3-1-.2-2 1.4-1.4 2 .2 1-3-2-1z"],
  back: ["M15 5l-7 7 7 7"],
  plus: ["M12 5v14", "M5 12h14"],
  refresh: ["M20 11a8 8 0 1 0-2.3 5.7", "M20 5v6h-6"],
  more: ["M5 12h.01", "M12 12h.01", "M19 12h.01"],
  send: ["M5 12l14-7-6 14-2-6z"],
  me: ["M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z", "M5 20h14"],
  close: ["M6 6l12 12", "M18 6L6 18"],
  reset: ["M4 4v6h6", "M4 10a8 8 0 1 1 2 6"],
  minus: ["M5 12h14"],
  grid: ["M5 5h5v5H5z", "M14 5h5v5h-5z", "M5 14h5v5H5z", "M14 14h5v5h-5z"],
  swap: ["M7 7h12l-3-3", "M17 17H5l3 3"],
  exchange: ["M6 9h12l-3.5-3.5", "M18 15H6l3.5 3.5"],
  check: ["M5 12.5l4.5 4.5L19 7.5"],
  undo: ["M9 7L5 11l4 4", "M5 11h9a5 5 0 0 1 0 10h-2"],
  heart2: ["M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"],
  comment: ["M4 5h16v11H9l-5 4z"],
  palette: ["M12 3a9 9 0 1 0 0 18c1.2 0 1.8-.8 1.8-1.7 0-1.3-1-1.6-1-2.6 0-.9.8-1.5 1.7-1.5H17a4 4 0 0 0 4-4c0-4.5-4-8.2-9-8.2z", "M7.5 11h.01", "M10 7h.01", "M15 7.5h.01"],
  split: ["M4 5h16v14H4z", "M12 5v14"],
  moments: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M12 3l3 9", "M21 12l-9 3", "M12 21l-3-9", "M3 12l9-3"],
  square: ["M9 4L7 20", "M17 4l-2 16", "M4 9h16", "M3 15h16"],
  wallet: ["M4 7h15a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4z", "M4 7l11-3v3", "M16 13h2"],
  bag: ["M5 8h14l-1 12H6z", "M9 8V6a3 3 0 0 1 6 0v2"],
  calendar: ["M4 6h16v14H4z", "M4 10h16", "M8 3v4", "M16 3v4"],
  weather: ["M7 18h10a4 4 0 0 0 0-8 6 6 0 0 0-11 2 3 3 0 0 0 1 6z", "M16 4v2", "M20 7l-1.5 1"],
  photo: ["M4 5h16v14H4z", "M4 16l5-5 4 4 3-3 4 4", "M15.5 9h.01"],
  star: ["M12 4l2.5 5.2 5.5.8-4 3.9 1 5.6L12 17l-5 2.5 1-5.6-4-3.9 5.5-.8z"],
  note: ["M6 3h9l3 3v15H6z", "M9 10h6", "M9 14h6", "M9 18h4"],
  book: ["M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z", "M5 17a3 3 0 0 1 3-3h11"],
  search: ["M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z", "M20 20l-4-4"],
  heart: ["M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"],
  unfold: ["M4 5h7v14H4z", "M13 5h7v14h-7z"],
  fold: ["M7 5h10v14H7z", "M12 5v14"],
  smile: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M8.5 14.5c1 1.2 2.2 1.8 3.5 1.8s2.5-.6 3.5-1.8", "M9 9.5h.01", "M15 9.5h.01"],
  quote: ["M9 7H5v6h4l-2 4", "M19 7h-4v6h4l-2 4"],
  redpacket: ["M6 3h12a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z", "M5 8.5c4 3 10 3 14 0", "M12 10.5v.01"],
  mic: ["M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3z", "M5.5 11a6.5 6.5 0 0 0 13 0", "M12 17.5V21"],
  location: ["M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z", "M12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z"],
  shake: ["M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z", "M3.5 8.5c-1 2-1 5 0 7", "M20.5 8.5c1 2 1 5 0 7", "M11 18h2"],
  copy: ["M9 9h10v11H9z", "M5 15V4h10"],
  trash: ["M4 7h16", "M9 7V4h6v3", "M6.5 7l1 13h9l1-13"],
  hand: ["M8 13V6a1.5 1.5 0 0 1 3 0v5", "M11 11V4.5a1.5 1.5 0 0 1 3 0V11", "M14 11V6a1.5 1.5 0 0 1 3 0v7c0 4-2.5 7-6 7-2.5 0-4-1.2-5.5-3.5L3.8 14a1.5 1.5 0 0 1 2.4-1.8L8 14"],
  sparkle: ["M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z", "M19 16l.7 1.8 1.8.7-1.8.7L19 21l-.7-1.8-1.8-.7 1.8-.7z"],
  import: ["M5 4h9l5 5v11H5z", "M14 4v5h5", "M12 11v6", "M9.5 14.5L12 17l2.5-2.5"],
  camera: ["M4 8h3l2-3h6l2 3h3v11H4z", "M12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z"],
  keyboard: ["M3 6h18v12H3z", "M7 10h.01", "M11 10h.01", "M15 10h.01", "M8 14h8"],
  edit: ["M4 20h4L19 9l-4-4L4 16z", "M13.5 6.5l4 4"],
  wave: ["M6 10v4", "M10 7v10", "M14 9v6", "M18 11v2"],
  userplus: ["M10 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z", "M3 20c1.3-3.6 4-5.5 7-5.5 1.6 0 3 .5 4.2 1.4", "M18 14v6", "M15 17h6"],
  chevron: ["M9 6l6 6-6 6"],
  resize: ["M20 10v10H10", "M20 20L13 13"],
  link: ["M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1", "M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"],
  forward: ["M14 5l6 6-6 6", "M20 11H10a6 6 0 0 0-6 6v2"],
  share: ["M12 4v11", "M8 8l4-4 4 4", "M5 13v6h14v-6"],
  sun: ["M12 16.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9z", "M12 2.5v2", "M12 19.5v2", "M2.5 12h2", "M19.5 12h2", "M5.3 5.3l1.4 1.4", "M17.3 17.3l1.4 1.4", "M5.3 18.7l1.4-1.4", "M17.3 6.7l1.4-1.4"],
  cloud: ["M7 18h10.5a4 4 0 0 0 .4-8 6 6 0 0 0-11.5 1.6A3.2 3.2 0 0 0 7 18z"],
  rain: ["M7 15h10.5a4 4 0 0 0 .4-8 6 6 0 0 0-11.5 1.6A3.2 3.2 0 0 0 7 15z", "M9 18l-1 2.5", "M13 18l-1 2.5", "M17 18l-1 2.5"],
  snow: ["M7 14h10.5a4 4 0 0 0 .4-8 6 6 0 0 0-11.5 1.6A3.2 3.2 0 0 0 7 14z", "M9 18h.01", "M12 20h.01", "M15 18h.01", "M12 17h.01"],
  storm: ["M7 15h10.5a4 4 0 0 0 .4-8 6 6 0 0 0-11.5 1.6A3.2 3.2 0 0 0 7 15z", "M12.5 15l-2 4h3l-2 3.5"],
  fog: ["M4 9h16", "M6 13h12", "M4 17h16"],
  clock: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M12 7.5V12l3 2"],
  cake: ["M5 11h14v9H5z", "M5 15c2.3 1.3 4.7 1.3 7 0s4.7-1.3 7 0", "M12 11V7.5", "M12 7.5c-1 0-1.5-.8-1.2-1.7L12 3.5l1.2 2.3c.3.9-.2 1.7-1.2 1.7z"],
  history: ["M3 12a9 9 0 1 0 3-6.7", "M3 4v4h4", "M12 8v4l3 2"],
  repost: ["M7 7h10l-3-3", "M17 7v5", "M17 17H7l3 3", "M7 17v-5"],
  bell: ["M6 16V11a6 6 0 1 1 12 0v5l2 2H4z", "M10 20a2 2 0 0 0 4 0"],
  mail: ["M4 6h16v12H4z", "M4 7l8 6 8-6"],
  music: ["M9 18V6l11-2v12", "M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", "M17 19a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"],
  play: ["M7 5l12 7-12 7z"],
  pause: ["M8 5v14", "M16 5v14"],
  next: ["M6 5l10 7-10 7z", "M18 5v14"],
  prev: ["M18 5L8 12l10 7z", "M6 5v14"],
  shuffle: ["M4 7h3c4 0 6 10 10 10h3", "M4 17h3c1.6 0 2.8-1.6 3.9-3.4", "M13.1 9.4C14.2 7.6 15.4 7 17 7h3", "M18 4l3 3-3 3", "M18 14l3 3-3 3"],
  repeat: ["M4 11V9a3 3 0 0 1 3-3h12", "M16 3l3 3-3 3", "M20 13v2a3 3 0 0 1-3 3H5", "M8 21l-3-3 3-3"],
  headphones: ["M4 15v-3a8 8 0 0 1 16 0v3", "M4 15h3v6H5a1 1 0 0 1-1-1z", "M20 15h-3v6h2a1 1 0 0 0 1-1z"],
  flame: ["M12 21c4 0 7-3 7-7 0-5-5-7-5-11-3 2-5 5-5 8-1-1-2-2-2-4-2 2-2 4-2 7 0 4 3 7 7 7z"],
  phone: ["M5 4h3.5l1.8 4.4-2.3 1.5a11 11 0 0 0 6.1 6.1l1.5-2.3L20 15.5V19a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1z"],
  video: ["M3 7h12v10H3z", "M15 10.5l6-3.5v10l-6-3.5"],
  voicemail: ["M6.5 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z", "M17.5 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z", "M6.5 15.5h11"],
  micoff: ["M9 9V6a3 3 0 0 1 6 0v6a3 3 0 0 1-.6 1.8", "M5.5 11a6.5 6.5 0 0 0 10.4 5.2", "M12 17.5V21", "M4 4l16 16"],
  speaker: ["M4 9h4l5-4v14l-5-4H4z", "M16.5 8.5a5 5 0 0 1 0 7", "M19 6a8.5 8.5 0 0 1 0 12"],
  callin: ["M19 5l-6 6", "M13 6v5h5"],
  callout: ["M13 11l6-6", "M14 5h5v5"],
  hash: ["M9 4L7 20", "M17 4l-2 16", "M4 9h16", "M3 15h16"],
  home: ["M4 11l8-7 8 7", "M6 10v10h12V10"],
  globe: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M3 12h18", "M12 3c3 3 3 15 0 18", "M12 3c-3 3-3 15 0 18"],
  verified: ["M12 3l2.3 1.7 2.8-.3 1 2.7 2.5 1.4-.6 2.8 1 2.6-2.3 1.7-.3 2.8-2.8.4L12 21l-2.3-1.7-2.8.3-1-2.7-2.5-1.4.6-2.8-1-2.6 2.3-1.7.3-2.8 2.8-.4z", "M8.5 12l2.5 2.5 4.5-5"],
  cart: ["M3 4h2l2.4 11h10.2L20 7H6.2", "M9 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2z", "M17 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2z"],
  truck: ["M3 6h11v10H3z", "M14 10h4l3 3v3h-7", "M7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z", "M17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z"],
  gift: ["M4 10h16v10H4z", "M3 7h18v3H3z", "M12 7v13", "M12 7c-2-4-6-3-5 0", "M12 7c2-4 6-3 5 0"],
  box: ["M4 8l8-4 8 4v8l-8 4-8-4z", "M4 8l8 4 8-4", "M12 12v8"],
  fire: ["M12 21c4 0 7-2.7 7-6.5 0-4-3-6-4-9.5-1.5 2-2 3.5-2 5-1.5-1-2.5-3-2.5-5C7 7 5 10.5 5 14.5 5 18.3 8 21 12 21z"]
};
var AVATAR_PALETTE = [
  ["#dcbcab", "#b98f80"],
  ["#dccba6", "#b9a57c"],
  ["#b9c8b4", "#8fa18b"],
  ["#b3c0cf", "#8597ab"],
  ["#c7b9d0", "#9d8ca9"],
  ["#dab5ba", "#b48a92"],
  ["#adc5c7", "#7f9fa2"],
  ["#cdbfac", "#a69580"]
];
function seedIndex(seed) {
  let n = 0;
  for (const ch of seed) n = n * 31 + ch.charCodeAt(0) >>> 0;
  return n % AVATAR_PALETTE.length;
}
function avatarColor(seed) {
  return AVATAR_PALETTE[seedIndex(seed)][1];
}
var urlCache = /* @__PURE__ */ new Map();
var imageLoader = null;
function setImageLoader(fn) {
  imageLoader = fn;
}
function avatar(name, size = 40, img) {
  const [a, b] = AVATAR_PALETTE[seedIndex(name)];
  const el2 = h(
    "div",
    {
      class: "sp-avatar",
      style: { width: `${size}px`, height: `${size}px`, background: `linear-gradient(145deg, ${a}, ${b})`, fontSize: `${Math.round(size * 0.42)}px`, borderRadius: `${Math.round(size * 0.28)}px` }
    },
    Array.from(name)[0] ?? "?"
  );
  if (img && imageLoader) {
    let p = urlCache.get(img);
    if (!p) {
      p = imageLoader(img);
      urlCache.set(img, p);
    }
    void p.then((url) => {
      if (!url) return;
      el2.textContent = "";
      el2.classList.add("sp-avatar-img");
      el2.style.background = `center / cover no-repeat url("${url}")`;
    });
  }
  return el2;
}
function clamp(v, lo, hi) {
  return Math.min(Math.max(v, lo), Math.max(lo, hi));
}
function switchEl(on, onChange) {
  const b = h("button", { class: "sp-switch", role: "switch", "aria-checked": String(on) });
  b.addEventListener("click", (e) => {
    e.preventDefault();
    on = !on;
    b.setAttribute("aria-checked", String(on));
    onChange(on);
  });
  return b;
}

// src/ui/assets.ts
var DB = "stphone-assets";
var STORE = "images";
var MAX_INPUT = 15 * 1024 * 1024;
var MAX_SIDE = 1600;
var TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
var ASSET_KINDS = [
  { id: "wallpaper", label: "壁纸" },
  { id: "chatbg", label: "聊天背景" },
  { id: "bubble", label: "气泡" },
  { id: "avatar", label: "头像" },
  { id: "sticker", label: "表情" },
  { id: "back", label: "手机背面" },
  { id: "ear", label: "耳朵" },
  { id: "head", label: "公仔头" },
  { id: "charm", label: "挂饰" },
  { id: "cover", label: "朋友圈封面" },
  { id: "photo", label: "相册照片" },
  { id: "shop", label: "商品图" },
  { id: "icon", label: "App 图标" },
  { id: "other", label: "其他" }
];
var dbp = null;
function db() {
  dbp ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("无法打开本机素材库"));
  });
  return dbp;
}
function tx(mode, fn) {
  return db().then(
    (d) => new Promise((resolve, reject) => {
      const t = d.transaction(STORE, mode);
      const req = fn(t.objectStore(STORE));
      t.oncomplete = () => resolve(req.result);
      t.onerror = () => reject(t.error ?? new Error("素材库读写失败"));
      t.onabort = () => reject(t.error ?? new Error("素材库写入被中止（可能是存储空间不足）"));
    })
  );
}
async function decode(file) {
  try {
    return await createImageBitmap(file);
  } catch {
    throw new Error("这张图片无法解码，换一张 PNG、JPEG 或 WebP 试试");
  }
}
async function saveImage(file, kind = "other", name) {
  if (!TYPES.includes(file.type)) throw new Error("只支持 PNG、JPEG、WebP、GIF 图片");
  if (file.size > MAX_INPUT) throw new Error("图片太大（超过 15MB）");
  const bmp = await decode(file);
  let blob = file;
  let { width: w, height: h2 } = bmp;
  if (file.type !== "image/gif" && (Math.max(w, h2) > MAX_SIDE || file.size > 1.5 * 1024 * 1024)) {
    const k = Math.min(1, MAX_SIDE / Math.max(w, h2));
    w = Math.round(w * k);
    h2 = Math.round(h2 * k);
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h2;
    c.getContext("2d")?.drawImage(bmp, 0, 0, w, h2);
    blob = await new Promise((res, rej) => c.toBlob((b) => b ? res(b) : rej(new Error("压缩失败")), "image/webp", 0.9));
  }
  bmp.close();
  const id = `img_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  await tx("readwrite", (s) => s.put({ id, blob, name: name ?? file.name.replace(/\.[a-z0-9]+$/i, "").slice(0, 30), w, h: h2, created: Date.now(), kind }));
  return id;
}
var urls = /* @__PURE__ */ new Map();
async function imageUrl(id) {
  if (!id) return null;
  const hit = urls.get(id);
  if (hit) return hit;
  try {
    const rec = await tx("readonly", (s) => s.get(id)) ?? null;
    if (!rec) return null;
    const url = URL.createObjectURL(rec.blob);
    urls.set(id, url);
    return url;
  } catch {
    return null;
  }
}
async function deleteImage(id) {
  const u = urls.get(id);
  if (u) URL.revokeObjectURL(u);
  urls.delete(id);
  await tx("readwrite", (s) => s.delete(id));
}
function pickImages(kind, multiple = true) {
  return new Promise((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = TYPES.join(",");
    input.multiple = multiple;
    input.onchange = async () => {
      const files = [...input.files ?? []];
      const ids = [];
      let err = null;
      for (const f of files) {
        try {
          ids.push(await saveImage(f, kind));
        } catch (e) {
          err = e;
        }
      }
      if (!ids.length && err) reject(err);
      else resolve(ids);
    };
    input.click();
  });
}
async function listImages(kind) {
  try {
    const all = await tx("readonly", (s) => s.getAll()) ?? [];
    return all.map((r) => ({ id: r.id, name: r.name, kind: r.kind ?? "other", w: r.w, h: r.h, created: r.created, ...r.meaning ? { meaning: r.meaning } : {} })).filter((r) => !kind || r.kind === kind).sort((a, b) => b.created - a.created);
  } catch {
    return [];
  }
}
async function updateImage(id, patch) {
  const rec = await tx("readonly", (s) => s.get(id));
  if (!rec) return;
  await tx("readwrite", (s) => s.put({ ...rec, ...patch.name !== void 0 ? { name: patch.name.slice(0, 30) } : {}, ...patch.kind ? { kind: patch.kind } : {}, ...patch.meaning !== void 0 ? { meaning: patch.meaning.slice(0, 20) } : {} }));
}
function blobToDataUrl(b) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => rej(r.error);
    r.readAsDataURL(b);
  });
}
async function exportImages(ids) {
  const all = await tx("readonly", (s) => s.getAll()) ?? [];
  const out = [];
  for (const r of all) {
    if (ids && !ids.includes(r.id)) continue;
    out.push({ id: r.id, name: r.name, kind: r.kind ?? "other", ...r.meaning ? { meaning: r.meaning } : {}, data: await blobToDataUrl(r.blob) });
  }
  return out;
}
async function importImages(list) {
  let n = 0;
  for (const it of list) {
    if (!/^img_[a-z0-9]+$/i.test(it.id) || !String(it.data).startsWith("data:image/")) continue;
    const exists = await tx("readonly", (s) => s.get(it.id));
    if (exists) continue;
    const blob = await (await fetch(it.data)).blob();
    if (!TYPES.includes(blob.type)) continue;
    const bmp = await decode(blob);
    const { width: w, height: h2 } = bmp;
    bmp.close();
    await tx("readwrite", (s) => s.put({ id: it.id, blob, name: String(it.name ?? "").slice(0, 30), w, h: h2, created: Date.now(), kind: it.kind ?? "other", ...it.meaning ? { meaning: String(it.meaning).slice(0, 20) } : {} }));
    n++;
  }
  return n;
}
async function storageUsage() {
  try {
    const e = await navigator.storage?.estimate?.();
    if (!e?.usage) return "未知";
    return `${(e.usage / 1024 / 1024).toFixed(1)}MB`;
  } catch {
    return "未知";
  }
}

// src/ui/charms.ts
var NS = "http://www.w3.org/2000/svg";
function el(tag, attrs, ...children) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  n.append(...children);
  return n;
}
function cord(color, len) {
  return el("path", { d: `M40 0 C30 ${len * 0.3} 50 ${len * 0.6} 40 ${len}`, stroke: color, "stroke-width": 3, fill: "none", "stroke-linecap": "round" });
}
var DRAW = {
  strap: (c) => [
    el("path", { d: "M40 0 C22 30 22 70 40 92 C58 70 58 30 40 0", stroke: c, "stroke-width": 4, fill: "none" }),
    el("circle", { cx: 40, cy: 98, r: 8, fill: "#fff", stroke: c, "stroke-width": 2 }),
    el("path", { d: "M34 106 L30 140 M40 106 L40 144 M46 106 L50 140", stroke: c, "stroke-width": 3, "stroke-linecap": "round" })
  ],
  chain: (c) => {
    const links = [];
    for (let i = 0; i < 6; i++) {
      links.push(
        el("ellipse", {
          cx: 40,
          cy: 8 + i * 15,
          rx: i % 2 ? 3 : 6,
          ry: 9,
          fill: "none",
          stroke: "#c9ccd3",
          "stroke-width": 2.5
        })
      );
    }
    links.push(el("path", { d: "M40 140 C14 118 22 96 40 108 C58 96 66 118 40 140 Z", fill: c, stroke: "#fff", "stroke-width": 2 }));
    return links;
  },
  pearl: (c) => {
    const beads = [];
    for (let i = 0; i < 9; i++) {
      const y = 6 + i * 12;
      const x = 40 + Math.sin(i * 0.7) * 6;
      beads.push(el("circle", { cx: x, cy: y, r: 5.5, fill: "#fbf8f3", stroke: "#e3dccf", "stroke-width": 1 }));
      beads.push(el("circle", { cx: x - 1.8, cy: y - 1.8, r: 1.5, fill: "#fff" }));
    }
    beads.push(el("path", { d: "M40 122 L26 112 L26 132 Z M40 122 L54 112 L54 132 Z", fill: c }));
    beads.push(el("circle", { cx: 40, cy: 122, r: 4, fill: c }));
    return beads;
  },
  star: (c) => [
    cord("#d6c7b2", 84),
    el("path", { d: "M40 84 L48 104 L69 105 L52 118 L58 139 L40 127 L22 139 L28 118 L11 105 L32 104 Z", fill: c, stroke: "#fff", "stroke-width": 2, "stroke-linejoin": "round" })
  ],
  bear: (c) => [
    cord("#d6c7b2", 80),
    el("circle", { cx: 25, cy: 92, r: 9, fill: c }),
    el("circle", { cx: 55, cy: 92, r: 9, fill: c }),
    el("circle", { cx: 40, cy: 110, r: 24, fill: c }),
    el("ellipse", { cx: 40, cy: 117, rx: 10, ry: 8, fill: "#fff", opacity: 0.85 }),
    el("circle", { cx: 32, cy: 106, r: 2.5, fill: "#3a2a20" }),
    el("circle", { cx: 48, cy: 106, r: 2.5, fill: "#3a2a20" }),
    el("ellipse", { cx: 40, cy: 114, rx: 3, ry: 2, fill: "#3a2a20" })
  ]
};
function charmSvg(kind, color) {
  const draw = DRAW[kind] ?? DRAW.strap;
  return el("svg", { viewBox: "0 0 80 160", width: 80, height: 160 }, ...draw(color));
}
var CHARMS = [
  { label: "无", value: "none" },
  { label: "挂绳流苏", value: "strap" },
  { label: "链子爱心", value: "chain" },
  { label: "珍珠串", value: "pearl" },
  { label: "星星", value: "star" },
  { label: "小熊", value: "bear" }
];

// src/ui/phone.ts
var SCREEN_H = 630;
var OUTER_W = 430;
var INNER_W = 888;
var RAIL_W = 68;
var SIDE_W = 360;
var BEZEL = 5;
var MARGIN = 8;
var AUTO_HEIGHT = 0.64;
var CHARM_H = 150;
function decoGeometry(t, W, H, Wf) {
  if (t.caseStyle === "none") return { protrude: 0 };
  const k = Math.max(0.4, Math.min(2.2, t.earScale || 1));
  const cx = W / 2;
  const out = { protrude: 0 };
  let head;
  if (t.plushHead) {
    const hw = Wf * 0.8;
    const hh = hw * 0.66;
    head = { x: cx - hw / 2, y: -hh * 0.7, w: hw, h: hh };
    out.head = head;
  }
  const d = Wf * 0.3 * k;
  if (t.caseEars === "bear") {
    const y = head ? head.y - d * 0.32 : -d * 0.62;
    const off = head ? head.w * 0.36 : cx - Wf * 0.22;
    out.earL = { x: cx - off - d / 2, y, w: d, h: d };
    out.earR = { x: cx + off - d / 2, y, w: d, h: d };
  } else if (t.caseEars === "cat") {
    const s = d * 0.78;
    const y = head ? head.y - s * 0.32 : -s * 0.55;
    const off = head ? head.w * 0.3 : cx - Wf * 0.22;
    out.earL = { x: cx - off - s / 2, y, w: s, h: s, rot: -12 };
    out.earR = { x: cx + off - s / 2, y, w: s, h: s, rot: 12 };
  } else if (t.caseEars === "dog") {
    const w = d * 0.62;
    const hgt = d * 1.3;
    out.earL = { x: -w * 0.62, y: -d * 0.12, w, h: hgt, rot: 14 };
    out.earR = { x: W - w * 0.38, y: -d * 0.12, w, h: hgt, rot: -14 };
  } else if (t.caseEars === "frog") {
    const e = d * 0.82;
    const off = cx - Wf * 0.25;
    out.earL = { x: cx - off - e / 2, y: -e * 0.66, w: e, h: e };
    out.earR = { x: cx + off - e / 2, y: -e * 0.66, w: e, h: e };
  } else if (t.caseEars === "sheep") {
    const e = d * 0.72;
    out.earL = { x: -e * 0.3, y: -e * 0.38, w: e, h: e, rot: -10 };
    out.earR = { x: W - e * 0.7, y: -e * 0.38, w: e, h: e, rot: 10 };
  } else if (t.caseEars === "bunny") {
    const w = d * 0.46;
    const hgt = d * 1.45;
    const y = head ? head.y - hgt * 0.78 : -hgt * 0.86;
    const off = head ? head.w * 0.17 : Wf * 0.17;
    out.earL = { x: cx - off - w / 2, y, w, h: hgt, rot: -9 };
    out.earR = { x: cx + off - w / 2, y, w, h: hgt, rot: 9 };
  }
  if (t.plushTail) {
    const tw = Wf * 0.2;
    out.tail = { x: W - tw * 0.2, y: H * 0.64, w: tw, h: tw };
  }
  const tops = [out.head?.y, out.earL?.y].filter((v) => v !== void 0);
  out.protrude = Math.ceil(Math.max(0, ...tops.map((v) => -v)));
  return out;
}
var WIDE = 640;
var Pane = class {
  constructor(phone, appId) {
    this.phone = phone;
    this.appId = appId;
    const homeBar = h("button", { class: "sp-homebar", title: "回到主屏幕", "aria-label": "回到主屏幕", onclick: () => phone.goHome() });
    this.el = h("div", { class: "sp-pane", dataset: { app: appId } }, homeBar);
    this.el.addEventListener("pointerdown", () => phone.setActive(this), true);
  }
  phone;
  appId;
  el;
  stack = [];
  /** 上次排版时是否为宽屏（两栏） */
  wide;
  get width() {
    return this.phone.paneWidth(this);
  }
  /** 兼容旧代码：主屏幕以外都视为“左”，侧边小窗为“右” */
  get side() {
    return this.phone.sidePane === this ? "right" : "left";
  }
  get top() {
    return this.stack.at(-1);
  }
  push(factory) {
    this.phone.creating = this;
    const v = factory(this.phone);
    v.factory ??= factory;
    this.top?.el.classList.add("sp-behind");
    v.el.classList.add("sp-view");
    this.el.insertBefore(v.el, this.el.lastChild);
    this.stack.push(v);
    this.phone.syncChrome();
    return v;
  }
  /** 返回上一页；已经在 App 首页时回到主屏幕（App 留在后台） */
  pop() {
    if (this.stack.length <= 1) {
      if (this.appId !== "home") this.phone.goHome(this);
      return;
    }
    const v = this.stack.pop();
    v?.destroy?.();
    v?.el.remove();
    this.top?.el.classList.remove("sp-behind");
    this.top?.update?.();
    this.phone.syncChrome();
  }
  popToRoot() {
    while (this.stack.length > 1) this.pop();
  }
  goHome() {
    this.phone.goHome(this);
  }
  clear() {
    for (const v of this.stack) {
      v.destroy?.();
      v.el.remove();
    }
    this.stack.length = 0;
  }
};
var Phone = class {
  constructor(app, settings) {
    this.app = app;
    this.settings = settings;
    this.statusBar = h(
      "div",
      { class: "sp-statusbar", title: "拖动这里移动手机" },
      h("span", { class: "sp-time" }, "9:41"),
      h("span", { class: "sp-island" }),
      h("span", { class: "sp-sys" }, h("i", { class: "sp-signal" }), h("i", { class: "sp-wifi" }), h("i", { class: "sp-battery" }))
    );
    this.toastEl = h("div", { class: "sp-toast", role: "status", "aria-live": "polite" });
    this.bannerEl = h("button", { class: "sp-banner", "aria-live": "polite" });
    this.lockEl = h("div", { class: "sp-lock sp-hidden" });
    this.screen = h(
      "div",
      { class: "sp-screen" },
      this.statusBar,
      h("div", { class: "sp-crease", "aria-hidden": "true" }),
      this.bannerEl,
      this.lockEl,
      this.toastEl
    );
    this.rail = h("nav", { class: "sp-rail", "aria-label": "正在运行的 App" });
    this.sideBar = h("div", { class: "sp-sidebar" });
    this.screen.append(this.rail, this.sideBar);
    this.foldBtn = h("button", { class: "sp-ctl", onclick: () => this.toggleFold() });
    const controls = h(
      "div",
      { class: "sp-controls", role: "toolbar", "aria-label": "手机控制" },
      h("button", { class: "sp-ctl", title: "收起（Alt+P）", "aria-label": "收起", onclick: () => this.hide() }, icon("minus", 16)),
      this.foldBtn,
      h("button", { class: "sp-ctl", title: "翻面：看看手机背面和公仔壳", "aria-label": "翻面", onclick: () => this.flip() }, icon("swap", 16)),
      h("button", { class: "sp-ctl", title: "外观：颜色、手机壳、挂饰", "aria-label": "外观设置", onclick: () => this.openAppearance?.() }, icon("palette", 16)),
      h("button", { class: "sp-ctl", title: "复位位置和大小", "aria-label": "复位", onclick: () => this.resetPosition() }, icon("reset", 16))
    );
    const power = h("button", { class: "sp-side sp-power", title: "收起手机（Alt+P）", "aria-label": "收起手机", onclick: () => this.hide() });
    this.charmEl = h("div", { class: "sp-charm", "aria-hidden": "true" });
    this.earsEl = h(
      "span",
      { class: "sp-ears", "aria-hidden": "true" },
      h("span", { class: "sp-ear sp-ear-l" }, h("i")),
      h("span", { class: "sp-ear sp-ear-r" }, h("i")),
      h("span", { class: "sp-tail" }),
      h("span", { class: "sp-head" }),
      h("span", { class: "sp-face" }, h("i", { class: "sp-eye sp-eye-l" }), h("i", { class: "sp-eye sp-eye-r" }), h("i", { class: "sp-blush sp-blush-l" }), h("i", { class: "sp-blush sp-blush-r" }), h("i", { class: "sp-nose" }))
    );
    this.pawsEl = h("span", { class: "sp-ears sp-front", "aria-hidden": "true" }, h("span", { class: "sp-paw sp-paw-l" }, h("i"), h("i"), h("i")), h("span", { class: "sp-paw sp-paw-r" }, h("i"), h("i"), h("i")));
    this.caseEl = h(
      "div",
      { class: "sp-case" },
      h("span", { class: "sp-case-stitch", "aria-hidden": "true" }),
      h("span", { class: "sp-case-fur", "aria-hidden": "true" }),
      h("span", { class: "sp-lanyard", "aria-hidden": "true" }),
      h("span", { class: "sp-side sp-action" }),
      h("span", { class: "sp-side sp-vol1" }),
      h("span", { class: "sp-side sp-vol2" }),
      power,
      h("span", { class: "sp-hinge sp-hinge-top" }),
      h("span", { class: "sp-hinge sp-hinge-bottom" }),
      h("div", { class: "sp-device" }, this.screen),
      this.backEl = h("div", { class: "sp-back", "aria-hidden": "true" })
    );
    this.resizeEl = h("div", { class: "sp-resize", title: "拖动调整大小；双击恢复自动大小", "aria-label": "调整大小" }, icon("resize", 14));
    this.root = h("div", { id: "stphone-root", class: "stphone", role: "dialog", "aria-label": "特蕾莎小手机" }, this.charmEl, this.earsEl, this.caseEl, this.pawsEl, controls, this.resizeEl);
    {
      const NS3 = "http://www.w3.org/2000/svg";
      const defs2 = document.createElementNS(NS3, "svg");
      defs2.setAttribute("width", "0");
      defs2.setAttribute("height", "0");
      defs2.setAttribute("aria-hidden", "true");
      defs2.style.position = "absolute";
      const f = document.createElementNS(NS3, "filter");
      f.id = "sp-rough";
      const turb2 = document.createElementNS(NS3, "feTurbulence");
      turb2.setAttribute("type", "fractalNoise");
      turb2.setAttribute("baseFrequency", "0.05");
      turb2.setAttribute("numOctaves", "2");
      turb2.setAttribute("result", "n");
      const disp2 = document.createElementNS(NS3, "feDisplacementMap");
      disp2.setAttribute("in", "SourceGraphic");
      disp2.setAttribute("in2", "n");
      disp2.setAttribute("scale", "1.8");
      f.append(turb2, disp2);
      defs2.append(f);
      this.root.append(defs2);
    }
    this.badge = h("span", { class: "sp-badge" });
    this.launcher = h("button", { id: "stphone-launcher", class: "stphone", title: "特蕾莎小手机（Alt+P）", "aria-label": "打开特蕾莎小手机" }, h("span", { class: "sp-launcher-icon" }, h("i")), this.badge);
    this.outerBanner = h("button", { id: "stphone-banner", class: "stphone sp-hidden" });
    const NS2 = "http://www.w3.org/2000/svg";
    const defs = document.createElementNS(NS2, "svg");
    defs.setAttribute("width", "0");
    defs.setAttribute("height", "0");
    defs.setAttribute("aria-hidden", "true");
    defs.style.position = "absolute";
    const filter = document.createElementNS(NS2, "filter");
    filter.id = "sp-fuzz";
    for (const [k, v] of [["x", "-5%"], ["y", "-5%"], ["width", "110%"], ["height", "110%"]]) filter.setAttribute(k, v);
    const turb = document.createElementNS(NS2, "feTurbulence");
    turb.setAttribute("type", "fractalNoise");
    turb.setAttribute("baseFrequency", "0.9");
    turb.setAttribute("numOctaves", "2");
    turb.setAttribute("result", "t");
    const disp = document.createElementNS(NS2, "feDisplacementMap");
    disp.setAttribute("in", "SourceGraphic");
    disp.setAttribute("in2", "t");
    disp.setAttribute("scale", "5");
    disp.setAttribute("xChannelSelector", "R");
    disp.setAttribute("yChannelSelector", "G");
    filter.append(turb, disp);
    defs.append(filter);
    this.root.append(defs);
    document.body.append(this.root, this.launcher, this.outerBanner);
    this.applyTheme();
    this.setupDrag();
    this.setupResize();
    this.setupLauncher();
    const onResize = () => this.layout();
    window.addEventListener("resize", onResize);
    this.cleanups.push(() => window.removeEventListener("resize", onResize));
    const onKey = (e) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === "KeyP") {
        e.preventDefault();
        this.toggle();
      }
    };
    document.addEventListener("keydown", onKey);
    this.cleanups.push(() => document.removeEventListener("keydown", onKey));
  }
  app;
  settings;
  root;
  caseEl;
  screen;
  statusBar;
  toastEl;
  bannerEl;
  lockEl;
  charmEl;
  /** 壳耳朵：放在壳的后面，下半截被壳挡住，看起来像从壳上长出来 */
  earsEl;
  /** 公仔爪子：在壳的前面，像抱着手机 */
  pawsEl;
  /** 手机背面（翻面后看到的） */
  backEl;
  foldBtn;
  rail;
  sideBar;
  launcher;
  resizeEl;
  badge;
  outerBanner;
  /** 正在运行的 App（含主屏幕），按打开顺序 */
  tasks = /* @__PURE__ */ new Map();
  mainPane;
  sidePane = null;
  active;
  /** App 名称与图标，由 apps.ts 提供，用于应用栏 */
  appMeta = () => void 0;
  toastTimer;
  bannerTimer;
  outerTimer;
  cleanups = [];
  current = { x: 0, y: 0 };
  /** 正在创建视图的屏，视图工厂里用 phone.creating 拿到自己所在的屏 */
  creating;
  /** 正在创建的视图是否嵌在宽屏 App 的右栏里 */
  embedding = false;
  embedClose = null;
  /** 右栏里还有上一页：显示返回按钮（返回上一页而不是清空右栏） */
  embedBack = false;
  home;
  openAppearance;
  personViewFactory;
  /** 我的资料页 */
  meViewFactory;
  lockView;
  // ---------- 显示 ----------
  get visible() {
    return this.settings.visible;
  }
  get unfolded() {
    return !this.settings.folded;
  }
  /** 收起后作为摆件：缩小显示锁屏，带壳和挂饰 */
  get decor() {
    return !this.settings.visible && this.settings.idle === "decor";
  }
  show() {
    const wasHidden = !this.root.classList.contains("sp-open") || this.root.classList.contains("sp-decor");
    this.settings.visible = true;
    saveSettings();
    this.root.classList.remove("sp-decor", "sp-show-back");
    this.root.classList.add("sp-open");
    this.ensureHome();
    if (wasHidden && this.settings.lockScreen) this.lock();
    this.layout();
    this.refreshLauncher();
    this.outerBanner.classList.add("sp-hidden");
  }
  hide() {
    this.settings.visible = false;
    saveSettings();
    if (this.decor) {
      this.ensureHome();
      this.root.classList.add("sp-open", "sp-decor");
      this.root.classList.toggle("sp-show-back", this.settings.decorBack);
      this.lock();
      this.layout();
    } else {
      this.root.classList.remove("sp-open", "sp-decor");
    }
    this.refreshLauncher();
  }
  toggle() {
    if (this.visible) this.hide();
    else this.show();
  }
  // ---------- 锁屏 ----------
  lock() {
    if (!this.lockView) return;
    this.lockEl.replaceChildren(this.lockView(this, () => this.unlock()));
    this.lockEl.classList.remove("sp-hidden", "sp-unlocking");
  }
  unlock() {
    this.lockEl.classList.add("sp-unlocking");
    this.ensureHome();
    this.syncSlots();
    setTimeout(() => {
      this.lockEl.classList.add("sp-hidden");
      this.lockEl.classList.remove("sp-unlocking");
      this.lockEl.style.transform = "";
      this.lockEl.replaceChildren();
      this.mainPane?.top?.update?.();
    }, 220);
  }
  get locked() {
    return !this.lockEl.classList.contains("sp-hidden");
  }
  // ---------- 多任务（折叠屏） ----------
  ensureHome() {
    let home = this.tasks.get("home");
    if (!home) {
      home = new Pane(this, "home");
      this.tasks.set("home", home);
      this.screen.insertBefore(home.el, this.screen.querySelector(".sp-crease"));
      home.push(this.home);
    }
    if (!this.mainPane) {
      this.mainPane = home;
      this.active = home;
    }
    return home;
  }
  setActive(p) {
    this.active = p;
  }
  /**
   * 打开 App：已经在运行就切过去（保留原来的页面），否则新建。
   * side = true 时放进展开状态下的侧边小窗。
   */
  openApp(appId, root, opts = {}) {
    this.ensureHome();
    let pane = this.tasks.get(appId);
    if (!pane) {
      pane = new Pane(this, appId);
      this.tasks.set(appId, pane);
      this.screen.insertBefore(pane.el, this.screen.querySelector(".sp-crease"));
      this.placePane(pane, opts.side && this.unfolded ? "side" : "main");
      pane.push(root);
    } else {
      this.tasks.delete(appId);
      this.tasks.set(appId, pane);
      this.placePane(pane, opts.side && this.unfolded ? "side" : "main");
    }
    this.syncSlots();
    return pane;
  }
  placePane(pane, slot) {
    if (slot === "side") {
      if (this.mainPane === pane) this.mainPane = this.tasks.get("home");
      this.sidePane = pane;
    } else {
      if (this.sidePane === pane) this.sidePane = null;
      this.mainPane = pane;
    }
    this.active = pane;
  }
  /** 回到主屏幕；从侧边小窗里点“回到主屏幕”时只收起小窗 */
  goHome(from) {
    const home = this.ensureHome();
    if (from && from === this.sidePane) {
      this.sidePane = null;
    } else {
      home.popToRoot();
      this.mainPane = home;
      this.active = home;
    }
    this.syncSlots();
  }
  /** 退出 App：清掉它的页面；正在显示就回到主屏幕 */
  closeApp(appId) {
    const pane = this.tasks.get(appId);
    if (!pane || appId === "home") return;
    pane.clear();
    pane.el.remove();
    this.tasks.delete(appId);
    if (this.sidePane === pane) this.sidePane = null;
    if (this.mainPane === pane) this.mainPane = this.ensureHome();
    if (this.active === pane) this.active = this.mainPane;
    this.syncSlots();
  }
  /** 侧边小窗和主窗口互换 */
  swapSide() {
    if (!this.sidePane) return;
    const side = this.sidePane;
    const main = this.mainPane;
    this.mainPane = side;
    this.sidePane = main.appId === "home" ? null : main;
    this.active = side;
    this.syncSlots();
  }
  paneWidth(p) {
    if (!this.unfolded) return OUTER_W;
    if (p === this.sidePane) return SIDE_W;
    return INNER_W - RAIL_W;
  }
  /** 这块屏现在是否看得见（用于已读判断） */
  paneVisible(p) {
    if (!this.visible || this.locked) return false;
    return p === this.mainPane || this.unfolded && p === this.sidePane;
  }
  isConvOpen(personId) {
    return [...this.tasks.values()].some((p) => this.paneVisible(p) && p.top?.personId === personId);
  }
  /** 新内容（通知点开等）在这里打开：主窗口 */
  get activePane() {
    this.ensureHome();
    return this.active && this.paneVisible(this.active) ? this.active : this.mainPane;
  }
  /** 合上 / 展开：右半屏像书页一样翻过来（或翻开），机身宽度跟着变 */
  /**
   * 书本式折叠（iPhone Duo）：转轴在中间、竖着。
   * 合上：左半块绕转轴翻过来，盖在右半块上，翻过来的背面就是外屏；右边缘不动。
   * 展开：反过来，外屏那一面绕转轴翻回左边，露出内屏的左半块。
   * 动画期间用一块“翻页”盖住左半边：正面是内屏左半边的样子，背面是外屏。
   */
  toggleFold() {
    if (this.root.classList.contains("sp-folding")) return;
    const folding = !this.settings.folded;
    const back = this.showingBack;
    const animate = this.visible && !this.decor && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const apply = () => {
      const before = this.caseSize().w;
      this.settings.folded = folding;
      const after = this.caseSize().w;
      const cur2 = this.current;
      const shifted = { x: cur2.x + (back ? 0 : (before - after) * this.scale()), y: cur2.y };
      if (this.decor) this.settings.decorPos = shifted;
      else this.settings.pos = shifted;
      saveSettings();
      this.syncFold(true);
    };
    if (!animate) return apply();
    const DUR = 620;
    this.root.classList.add("sp-folding");
    if (folding) {
      const flap = this.makeFlap(0, back);
      requestAnimationFrame(() => requestAnimationFrame(() => flap.turn(180)));
      setTimeout(() => {
        apply();
        flap.remove();
        this.root.classList.remove("sp-folding");
      }, DUR);
    } else {
      apply();
      requestAnimationFrame(() => {
        const flap = this.makeFlap(180, back);
        requestAnimationFrame(() => requestAnimationFrame(() => flap.turn(0)));
        setTimeout(() => {
          flap.remove();
          this.root.classList.remove("sp-folding");
        }, DUR);
      });
    }
  }
  /** 折叠动画用的翻页：盖在展开手机的左半边，绕中间的转轴转 */
  makeFlap(start2, back = false) {
    const c = this.caseEl;
    const w = c.offsetWidth;
    const hgt = c.offsetHeight;
    const clone = c.cloneNode(true);
    const src = c.querySelectorAll("*");
    const dst = clone.querySelectorAll("*");
    src.forEach((el2, i) => {
      if (el2.scrollTop && dst[i]) dst[i].dataset.st = String(el2.scrollTop);
    });
    clone.classList.add("sp-flap-clone");
    clone.removeAttribute("title");
    clone.style.width = `${w}px`;
    clone.style.height = `${hgt}px`;
    const time = this.statusBar.querySelector(".sp-time")?.textContent ?? "";
    const front = h("div", { class: "sp-flap-face sp-flap-front" }, clone, h("i", { class: "sp-flap-shade" }));
    const cover2 = back ? null : h("div", { class: "sp-flap-face sp-flap-back" }, h("div", { class: "sp-flap-cover" }, h("span", { class: "sp-flap-island" }), h("b", null, time)));
    const flap = h("div", { class: `sp-flap${back ? " sp-flap-rear" : ""}`, style: { width: `${w / 2}px`, transform: `rotateY(${start2}deg)`, ...back ? { left: `${w / 2}px` } : {} } }, front, cover2);
    const wrap = h("div", { class: "sp-flap-wrap", "aria-hidden": "true", style: { left: `${c.offsetLeft}px`, top: `${c.offsetTop}px`, width: `${w}px`, height: `${hgt}px` } }, flap);
    this.root.append(wrap);
    for (const el2 of clone.querySelectorAll("[data-st]")) el2.scrollTop = Number(el2.dataset.st);
    this.root.classList.add("sp-flap-on");
    this.root.classList.toggle("sp-flap-rear-on", back);
    return {
      turn: (deg) => {
        flap.classList.add("sp-flap-go");
        flap.style.transform = `rotateY(${deg}deg)`;
        wrap.classList.toggle("sp-flap-closing", deg === 180);
      },
      remove: () => {
        wrap.remove();
        this.root.classList.remove("sp-flap-on", "sp-flap-rear-on");
      }
    };
  }
  foldTimer;
  flipTimer;
  get showingBack() {
    return this.root.classList.contains("sp-show-back");
  }
  /** 翻面：机身先转到侧面（压扁），换成另一面，再转回来 */
  flip(toBack = !this.showingBack, done) {
    if (toBack === this.showingBack) return done?.();
    clearTimeout(this.flipTimer);
    this.root.classList.add("sp-flip-out");
    this.flipTimer = setTimeout(() => {
      this.root.classList.toggle("sp-show-back", toBack);
      this.root.classList.remove("sp-flip-out");
      done?.();
    }, 170);
  }
  /** 背面：机身玻璃 + 相机平台（左上角横向黑色平台，两颗镜头、闪光灯、麦克风）；装了壳就是壳的背面和开孔，公仔壳画出公仔 */
  renderBack() {
    const t = this.settings.theme;
    const cam = h(
      "div",
      { class: "sp-cam" },
      h("i", { class: "sp-lens" }),
      h("i", { class: "sp-lens" }),
      h("span", { class: "sp-cam-side" }, h("i", { class: "sp-flash" }), h("i", { class: "sp-mic" }))
    );
    const ch = t.caseStyle !== "none" ? t.caseCharacter ?? "none" : "none";
    const face2 = ch === "none" ? null : h(
      "div",
      { class: "sp-char", dataset: { char: ch } },
      h("i", { class: "sp-c-belly" }),
      h("i", { class: "sp-c-patch sp-c-patch-l" }),
      h("i", { class: "sp-c-patch sp-c-patch-r" }),
      h("i", { class: "sp-c-eye sp-c-eye-l" }),
      h("i", { class: "sp-c-eye sp-c-eye-r" }),
      h("i", { class: "sp-c-blush sp-c-blush-l" }),
      h("i", { class: "sp-c-blush sp-c-blush-r" }),
      h("i", { class: "sp-c-snout" }),
      h("i", { class: "sp-c-nose" }),
      h("i", { class: "sp-c-mouth" }),
      h("i", { class: "sp-c-extra sp-c-extra-l" }),
      h("i", { class: "sp-c-extra sp-c-extra-r" })
    );
    this.backEl.replaceChildren(
      h("div", { class: "sp-back-cover" }, h("span", { class: "sp-back-time" })),
      h("div", { class: "sp-back-half" }, t.backImage ? h("div", { class: "sp-back-img" }) : null, t.backImage ? null : face2, t.backImage ? null : cam)
    );
    this.backEl.dataset.case = t.caseStyle;
    this.backEl.classList.toggle("sp-has-char", ch !== "none");
    if (t.backImage)
      void imageUrl(t.backImage).then((u) => {
        const el2 = this.backEl.querySelector(".sp-back-img");
        if (u && el2) el2.style.backgroundImage = `url("${u}")`;
      });
    this.syncBackTime();
  }
  /** 展开时背面的外屏显示时间（像息屏显示） */
  syncBackTime(text) {
    const el2 = this.backEl?.querySelector(".sp-back-time");
    if (!el2) return;
    el2.textContent = text ?? this.statusBar.querySelector(".sp-time")?.textContent ?? "";
  }
  /** 按当前形态把各个 App 放到主窗口、侧边小窗或后台 */
  syncSlots() {
    this.ensureHome();
    for (const p of [...this.tasks.values()]) {
      const slot = p === this.mainPane ? "main" : this.unfolded && p === this.sidePane ? "side" : "bg";
      p.el.dataset.slot = slot;
      p.el.style.setProperty("--sp-pane-w", `${this.paneWidth(p)}px`);
      const wide = this.paneWidth(p) >= WIDE;
      if (slot !== "bg" && p.wide !== void 0 && p.wide !== wide) this.relayoutPane(p);
      if (slot !== "bg") p.wide = wide;
      p.el.classList.toggle("sp-wide", wide && slot !== "bg");
    }
    this.root.classList.toggle("sp-has-side", this.unfolded && !!this.sidePane);
    this.renderRail();
    this.renderSideBar();
    this.syncChrome();
    this.mainPane.top?.update?.();
  }
  /** 展开时左侧的应用栏：主屏幕 + 正在运行的 App；点击切换，悬停可退出或放进侧边小窗 */
  renderRail() {
    const items = [
      h("button", { class: `sp-rail-home${this.mainPane.appId === "home" ? " sp-on" : ""}`, title: "主屏幕", "aria-label": "主屏幕", onclick: () => this.goHome() }, icon("grid", 22))
    ];
    for (const p of [...this.tasks.values()].reverse()) {
      if (p.appId === "home") continue;
      const meta = this.appMeta(p.appId);
      if (!meta) continue;
      const state = p === this.mainPane ? " sp-on" : p === this.sidePane ? " sp-side-on" : "";
      items.push(
        h(
          "div",
          { class: `sp-rail-item${state}` },
          h(
            "button",
            {
              class: "sp-rail-app",
              title: `${meta.name}（右键：放到侧边 / 退出）`,
              "aria-label": meta.name,
              onclick: () => this.openApp(p.appId, () => ({ el: h("div") })),
              oncontextmenu: (e) => (e.preventDefault(), this.railMenu(p, meta))
            },
            meta.iconEl()
          ),
          h("button", { class: "sp-rail-close", title: `退出${meta.name}`, "aria-label": `退出${meta.name}`, onclick: () => this.closeApp(p.appId) }, icon("close", 10)),
          h("span", { class: "sp-rail-name" }, meta.name)
        )
      );
    }
    this.rail.replaceChildren(...items);
  }
  railMenu(p, meta) {
    const menu = h(
      "div",
      { class: "sp-rail-menu", role: "menu" },
      h("div", { class: "sp-rail-menu-title" }, meta.name),
      p !== this.mainPane ? h("button", { role: "menuitem", onclick: () => (menu.remove(), this.openApp(p.appId, () => ({ el: h("div") }))) }, "在主窗口打开") : null,
      p !== this.sidePane ? h("button", { role: "menuitem", onclick: () => (menu.remove(), this.openApp(p.appId, () => ({ el: h("div") }), { side: true })) }, "放到侧边小窗") : null,
      h("button", { role: "menuitem", class: "sp-danger", onclick: () => (menu.remove(), this.closeApp(p.appId)) }, "退出"),
      h("button", { role: "menuitem", onclick: () => menu.remove() }, "取消")
    );
    this.screen.querySelector(".sp-rail-menu")?.remove();
    this.screen.append(menu);
  }
  /** 侧边小窗顶部的把手：换到主窗口、收起、退出 */
  renderSideBar() {
    const p = this.unfolded ? this.sidePane : null;
    if (!p) {
      this.sideBar.replaceChildren();
      return;
    }
    const meta = this.appMeta(p.appId);
    this.sideBar.replaceChildren(
      h("span", { class: "sp-sidebar-name" }, meta?.name ?? ""),
      h("button", { class: "sp-sidebar-btn", title: "和主窗口互换", "aria-label": "和主窗口互换", onclick: () => this.swapSide() }, icon("swap", 15)),
      h("button", { class: "sp-sidebar-btn", title: "收起小窗（App 留在应用栏）", "aria-label": "收起小窗", onclick: () => this.goHome(p) }, icon("minus", 15)),
      h("button", { class: "sp-sidebar-btn", title: `退出${meta?.name ?? ""}`, "aria-label": "退出", onclick: () => this.closeApp(p.appId) }, icon("close", 13))
    );
  }
  syncFold(rebuild = false) {
    this.root.classList.toggle("sp-unfolded", this.unfolded);
    this.screen.style.setProperty("--sp-screen-w", `${this.unfolded ? INNER_W : OUTER_W}px`);
    this.foldBtn.replaceChildren(icon(this.unfolded ? "fold" : "unfold", 16));
    this.foldBtn.title = this.unfolded ? "合上" : "展开";
    this.foldBtn.setAttribute("aria-label", this.foldBtn.title);
    if (rebuild && this.visible) {
      this.rebuild();
      return;
    }
    if (this.tasks.size) this.syncSlots();
    this.layout();
  }
  /**
   * 打开详情（会话、联系人资料）：
   * 屏幕够宽且当前 App 支持左右两栏时，在 App 右栏打开；否则压栈打开。
   */
  openDetail(from, factory) {
    const top = from.top;
    if (top?.showDetail && from.width >= WIDE) {
      top.showDetail(factory);
      return;
    }
    from.push(factory);
  }
  /** 视图的“返回”：嵌在右栏时清空右栏，否则出栈。在视图创建时调用。 */
  backFn(pane) {
    const close = this.embedding ? this.embedClose : null;
    return close ?? (() => pane.pop());
  }
  /** 视图顶栏的返回按钮；嵌在右栏时不显示 */
  backButton(pane) {
    if (this.embedding) {
      const close = this.embedClose;
      return this.embedBack && close ? h("button", { class: "sp-nav-btn", "aria-label": "返回", title: "返回", onclick: () => close() }, icon("back")) : h("span", { class: "sp-nav-btn", "aria-hidden": "true" });
    }
    const root = pane.stack.length === 0;
    return h("button", { class: "sp-nav-btn", "aria-label": root ? "返回主屏幕" : "返回", title: root ? "回到主屏幕（App 留在后台）" : "返回", onclick: () => pane.pop() }, icon("back"));
  }
  syncChrome() {
    const top = this.mainPane?.top;
    this.statusBar.classList.toggle("sp-light", !!top?.dark);
  }
  // ---------- 外观 ----------
  applyTheme() {
    const t = this.settings.theme;
    const s = this.root.style;
    s.setProperty("--sp-case", rgba(t.caseColor, t.caseTransparency));
    s.setProperty("--sp-case-solid", t.caseColor);
    s.setProperty("--sp-case-t", `${this.caseT()}px`);
    s.setProperty("--sp-body", t.bodyColor);
    s.setProperty("--sp-wall", t.wallpaper);
    s.setProperty("--sp-font", t.font);
    s.setProperty("--sp-mine-bg", rgba(t.mine.bg, t.mine.transparency));
    s.setProperty("--sp-mine-fg", t.mine.text);
    s.setProperty("--sp-other-bg", rgba(t.other.bg, t.other.transparency));
    s.setProperty("--sp-other-fg", t.other.text);
    s.setProperty("--sp-bubble-r", `${t.bubbleRadius}px`);
    s.setProperty("--sp-bubble-fs", `${t.bubbleFontSize}px`);
    s.setProperty("--sp-bubble-w", `${t.bubbleMaxWidth}%`);
    s.setProperty("--sp-bubble-p", `${t.bubblePadding}px`);
    const chatBg = t.dark && t.chatBgColor.toLowerCase() === "#ffffff" ? "#000000" : t.chatBgColor;
    s.setProperty("--sp-chat-bg", rgba(chatBg, t.chatBgTransparency));
    s.setProperty("--sp-accent", t.accent);
    s.setProperty("--sp-money", t.money);
    if (t.dark && t.other.bg.toLowerCase() === "#e9e9eb") {
      s.setProperty("--sp-other-bg", rgba("#262629", t.other.transparency));
      if (t.other.text.toLowerCase() === "#111111") s.setProperty("--sp-other-fg", "#ffffff");
    }
    s.setProperty("--sp-chat-dim", String(t.chatBgDim / 100));
    s.setProperty("--sp-slice", `${t.bubbleSlice}px`);
    s.setProperty("--sp-slice-n", String(t.bubbleSlice));
    s.setProperty("--sp-bimg-mode", t.bubbleImageRepeat ? "round" : "stretch");
    void this.applyImages();
    this.caseEl.dataset.style = t.caseStyle;
    this.caseEl.dataset.ears = t.caseStyle === "none" ? "none" : t.caseEars;
    const deco = t.caseStyle !== "none" && (t.caseEars !== "none" || t.plushHead || t.plushTail);
    this.earsEl.dataset.ears = deco ? t.caseEars : "none";
    this.earsEl.dataset.style = t.caseStyle;
    this.earsEl.classList.toggle("sp-has-head", !!t.plushHead);
    this.pawsEl.dataset.ears = "none";
    this.earsEl.dataset.char = t.caseCharacter ?? "none";
    this.renderBack();
    this.root.classList.toggle("sp-dark", t.dark);
    this.root.dataset.family = t.family ?? "porcelain";
    this.launcher.dataset.family = t.family ?? "porcelain";
    this.outerBanner.dataset.family = t.family ?? "porcelain";
    const pal = t.palette;
    const keys = [["bg", "--sp-bg"], ["card", "--sp-card"], ["text", "--sp-text"], ["sub", "--sp-sub"], ["line", "--sp-line"], ["onWall", "--sp-on-wall"], ["icon", "--sp-icon-bg"], ["iconFg", "--sp-icon-fg"]];
    for (const [k, v] of keys) {
      if (pal && !(t.dark && !t.family.match(/cyber|starry/) && (k === "bg" || k === "card" || k === "text" || k === "sub"))) s.setProperty(v, pal[k]);
      else s.removeProperty(v);
    }
    this.root.classList.toggle("sp-palette", !!pal);
    for (const el2 of [this.launcher, this.outerBanner]) {
      if (pal) {
        el2.style.setProperty("--sp-card", pal.card);
        el2.style.setProperty("--sp-text", pal.text);
        el2.style.setProperty("--sp-accent", t.accent);
      } else for (const v of ["--sp-card", "--sp-text", "--sp-accent"]) el2.style.removeProperty(v);
    }
    this.root.dataset.icon = t.iconStyle ?? "line";
    this.root.dataset.corner = t.corner ?? "normal";
    this.root.dataset.appAccent = t.appAccent ?? "brand";
    const pt = PATTERNS.find((x) => x.id === (t.pattern ?? "none")) ?? PATTERNS[0];
    const c = `color-mix(in srgb, var(--sp-text) ${t.patternStrength ?? 18}%, transparent)`;
    const img = pt.image === "none" ? "none" : pt.image.replaceAll("C", c);
    const on = t.patternOn ?? "both";
    s.setProperty("--sp-pat-w", on !== "app" ? img : "none");
    s.setProperty("--sp-pat-a", on !== "wall" ? img : "none");
    s.setProperty("--sp-pat-size", pt.size);
    this.charmEl.replaceChildren();
    if (t.charmImage) this.charmEl.append(h("span", { class: "sp-charm-img" }));
    else if (t.charm !== "none") this.charmEl.append(charmSvg(t.charm, t.charmColor));
    this.root.classList.toggle("sp-has-charm", t.charm !== "none" || !!t.charmImage);
    this.syncFold();
  }
  /** 图片素材异步从本机素材库取出；找不到时退回颜色设置 */
  async applyImages() {
    const t = this.settings.theme;
    const pairs = [
      ["--sp-chat-img", t.chatBgImage, ""],
      ["--sp-mine-img", t.mineImage, "sp-mine-img"],
      ["--sp-other-img", t.otherImage, "sp-other-img"],
      ["--sp-ear-img", t.earImage, "sp-has-ear-img"],
      ["--sp-head-img", t.headImage, "sp-has-head-img"],
      ["--sp-charm-img", t.charmImage, ""]
    ];
    for (const [prop, id, cls] of pairs) {
      const url = id ? await imageUrl(id) : null;
      if (url) this.root.style.setProperty(prop, `url("${url}")`);
      else this.root.style.removeProperty(prop);
      if (cls) this.root.classList.toggle(cls, !!url);
    }
    const wall = t.wallpaperImage ? await imageUrl(t.wallpaperImage) : null;
    this.root.style.setProperty("--sp-wall", wall ? `center / cover no-repeat url("${wall}")` : t.wallpaper);
  }
  // ---------- 尺寸与位置 ----------
  caseSize() {
    const c = this.caseT();
    const screenW = this.unfolded ? INNER_W : OUTER_W;
    return { w: screenW + 2 * (BEZEL + c), h: SCREEN_H + 2 * (BEZEL + c) };
  }
  /** 实际壳厚：不装壳时只留机身边框的位置 */
  caseT() {
    return this.settings.theme.caseStyle === "none" ? 4 : this.settings.theme.caseThickness;
  }
  deco() {
    const c = this.caseSize();
    const t = this.settings.theme;
    return decoGeometry(t, c.w, c.h, OUTER_W + 2 * (BEZEL + this.caseT()));
  }
  /** 公仔装饰（耳朵、大头）往壳外长：不占手机的尺寸，只用来尽量让它们留在窗口里 */
  earsH() {
    return 0;
  }
  protrude() {
    return this.deco().protrude;
  }
  /** 整个手机（含耳朵和挂饰）占用的大小 */
  /** 决定缩放和位置的大小：机身加耳朵。挂饰挂在外面，不影响手机大小，也可以垂出窗口 */
  fitSize() {
    const c = this.caseSize();
    return { w: c.w, h: this.earsH() + c.h };
  }
  naturalSize() {
    const c = this.caseSize();
    return { w: c.w, h: this.earsH() + c.h + (this.settings.theme.charm !== "none" || this.settings.theme.charmImage ? CHARM_H : 0) };
  }
  scale() {
    const { h: nh, w: nw } = this.fitSize();
    const fit = Math.min(window.innerHeight * AUTO_HEIGHT / nh, (window.innerWidth - 2 * MARGIN) / nw, 1);
    if (this.decor) return clamp(this.settings.decorScale || 0.32, 0.18, 0.8);
    const s = this.settings.scale > 0 ? this.settings.scale : fit;
    return clamp(s, 0.35, 1.2);
  }
  /** 把手机限制在窗口内；窗口比手机还小时保证左上角（拖动区域）可见。 */
  clampPos(x, y) {
    const s = this.scale();
    const { w, h: hh } = this.fitSize();
    const top = Math.min(MARGIN + this.protrude() * s, Math.max(MARGIN, window.innerHeight - hh * s - MARGIN));
    return { x: clamp(x, MARGIN, window.innerWidth - w * s - MARGIN), y: clamp(y, top, window.innerHeight - hh * s - MARGIN) };
  }
  defaultPos() {
    const s = this.scale();
    const { w, h: hh } = this.fitSize();
    return this.clampPos(window.innerWidth - w * s - 28, window.innerHeight - hh * s - 28);
  }
  layout() {
    const c = this.caseSize();
    const n = this.naturalSize();
    this.caseEl.style.width = `${c.w}px`;
    this.caseEl.style.height = `${c.h}px`;
    this.caseEl.style.top = `${this.earsH()}px`;
    this.earsEl.style.top = `${this.earsH()}px`;
    this.earsEl.style.width = `${c.w}px`;
    this.pawsEl.style.top = `${this.earsH()}px`;
    this.pawsEl.style.width = `${c.w}px`;
    const g = this.deco();
    const place = (sel, host, b) => {
      const el2 = host.querySelector(sel);
      if (!el2) return;
      el2.style.display = b ? "" : "none";
      if (!b) return;
      Object.assign(el2.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px`, transform: b.rot ? `rotate(${b.rot}deg)` : "" });
    };
    place(".sp-ear-l", this.earsEl, g.earL);
    place(".sp-ear-r", this.earsEl, g.earR);
    place(".sp-head", this.earsEl, g.head);
    place(".sp-face", this.earsEl, g.head);
    place(".sp-tail", this.earsEl, g.tail);
    place(".sp-paw-l", this.pawsEl, g.pawL);
    place(".sp-paw-r", this.pawsEl, g.pawR);
    this.charmEl.style.top = `${this.earsH() + c.h - 14}px`;
    this.resizeEl.style.left = `${c.w - 10}px`;
    this.resizeEl.style.top = `${this.earsH() + c.h - 10}px`;
    this.root.style.width = `${n.w}px`;
    this.root.style.height = `${n.h}px`;
    const s = this.scale();
    const d = this.defaultPos();
    const saved = this.decor ? this.settings.decorPos : this.settings.pos;
    const p = this.clampPos(saved?.x ?? d.x, saved?.y ?? d.y);
    this.root.style.transform = `translate(${p.x}px, ${p.y}px) scale(${s})`;
    this.current = p;
    this.placeLauncher();
  }
  resetPosition() {
    this.settings.pos = null;
    this.settings.decorPos = null;
    this.settings.launcherPos = null;
    this.settings.scale = 0;
    saveSettings();
    this.layout();
    this.toast("已复位");
  }
  setupDrag() {
    let start2 = null;
    const isHandle = (t) => {
      const el2 = t;
      if (!el2) return false;
      if (this.decor) return !el2.closest(".sp-resize");
      if (el2.closest("button, input, textarea, select, a, [contenteditable], .sp-lock")) return false;
      return el2 === this.caseEl || el2.classList.contains("sp-device") || el2.classList.contains("sp-side") || !!el2.closest(".sp-ears") || !!el2.closest(".sp-statusbar, .sp-charm, .sp-back");
    };
    const HINT = "拖动手机壳移动；双击复位";
    this.root.addEventListener("mouseover", (e) => {
      const want = !this.decor && isHandle(e.target) ? HINT : "";
      if (this.caseEl.title !== want) this.caseEl.title = want;
    });
    const down = (e) => {
      if (e.button !== 0 || !isHandle(e.target)) return;
      start2 = { px: e.clientX, py: e.clientY, x: this.current.x, y: this.current.y, id: e.pointerId };
      this.root.setPointerCapture(e.pointerId);
      this.root.classList.add("sp-dragging");
      e.preventDefault();
    };
    let lastX = 0;
    const move = (e) => {
      if (!start2 || e.pointerId !== start2.id) return;
      const p = this.clampPos(start2.x + e.clientX - start2.px, start2.y + e.clientY - start2.py);
      this.charmEl.style.setProperty("--sp-swing", `${clamp((lastX - p.x) * 1.5, -25, 25)}deg`);
      lastX = p.x;
      this.current = p;
      this.root.style.transform = `translate(${p.x}px, ${p.y}px) scale(${this.scale()})`;
    };
    const up = (e) => {
      if (!start2 || e.pointerId !== start2.id) return;
      const s0 = start2;
      start2 = null;
      this.root.classList.remove("sp-dragging");
      this.charmEl.style.setProperty("--sp-swing", "0deg");
      if (this.root.hasPointerCapture(e.pointerId)) this.root.releasePointerCapture(e.pointerId);
      if (this.decor) {
        const moved = Math.hypot(e.clientX - s0.px, e.clientY - s0.py) > 5;
        if (!moved) {
          const open = () => {
            this.show();
            this.unlock();
          };
          if (this.showingBack) this.flip(false, open);
          else open();
          return;
        }
        this.settings.decorPos = { ...this.current };
      } else this.settings.pos = { ...this.current };
      saveSettings();
    };
    this.root.addEventListener("pointerdown", down);
    this.root.addEventListener("pointermove", move);
    this.root.addEventListener("pointerup", up);
    this.root.addEventListener("pointercancel", up);
    this.caseEl.addEventListener("dblclick", (e) => {
      if (isHandle(e.target)) this.resetPosition();
    });
  }
  /** 右下角拖角调整大小：按指针到手机左上角的距离换算缩放 */
  setupResize() {
    let id = null;
    this.resizeEl.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      id = e.pointerId;
      if (this.decor) this.settings.decorPos = { ...this.current };
      else this.settings.pos = { ...this.current };
      this.resizeEl.setPointerCapture(e.pointerId);
      this.root.classList.add("sp-resizing");
    });
    this.resizeEl.addEventListener("pointermove", (e) => {
      if (id !== e.pointerId) return;
      const c = this.caseSize();
      const sx = (e.clientX - this.current.x) / c.w;
      const sy = (e.clientY - this.current.y) / (this.earsH() + c.h);
      const max = Math.min((window.innerHeight - this.current.y - MARGIN) / this.fitSize().h, (window.innerWidth - this.current.x - MARGIN) / this.fitSize().w);
      if (this.decor) this.settings.decorScale = Math.round(clamp(Math.max(sx, sy), 0.18, Math.min(0.8, max)) * 100) / 100;
      else this.settings.scale = Math.round(clamp(Math.max(sx, sy), 0.35, Math.min(1.2, Math.max(0.35, max))) * 100) / 100;
      this.layout();
    });
    const end = (e) => {
      if (id !== e.pointerId) return;
      id = null;
      this.root.classList.remove("sp-resizing");
      if (this.decor) this.settings.decorPos = { ...this.current };
      else this.settings.pos = { ...this.current };
      saveSettings();
    };
    this.resizeEl.addEventListener("pointerup", end);
    this.resizeEl.addEventListener("pointercancel", end);
    this.resizeEl.addEventListener("dblclick", () => {
      if (this.decor) this.settings.decorScale = 0.32;
      else this.settings.scale = 0;
      saveSettings();
      this.layout();
    });
  }
  // ---------- 收起时的小按钮 ----------
  setupLauncher() {
    let start2 = null;
    this.launcher.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      const r = this.launcher.getBoundingClientRect();
      start2 = { px: e.clientX, py: e.clientY, x: r.left, y: r.top, moved: false };
      this.launcher.setPointerCapture(e.pointerId);
    });
    this.launcher.addEventListener("pointermove", (e) => {
      if (!start2) return;
      const dx = e.clientX - start2.px;
      const dy = e.clientY - start2.py;
      if (!start2.moved && Math.hypot(dx, dy) < 5) return;
      start2.moved = true;
      this.settings.launcherPos = this.clampLauncher(start2.x + dx, start2.y + dy);
      this.placeLauncher();
    });
    this.launcher.addEventListener("pointerup", () => {
      if (!start2) return;
      const moved = start2.moved;
      start2 = null;
      if (moved) saveSettings();
      else this.toggle();
    });
  }
  clampLauncher(x, y) {
    return { x: clamp(x, MARGIN, window.innerWidth - 46 - MARGIN), y: clamp(y, MARGIN, window.innerHeight - 46 - MARGIN) };
  }
  placeLauncher() {
    const p = this.settings.launcherPos ?? { x: window.innerWidth - 46 - 20, y: window.innerHeight - 46 - 120 };
    const c = this.clampLauncher(p.x, p.y);
    this.launcher.style.left = `${c.x}px`;
    this.launcher.style.top = `${c.y}px`;
  }
  refreshLauncher(unread = Number(this.badge.dataset.n ?? 0)) {
    this.badge.dataset.n = String(unread);
    this.launcher.classList.toggle("sp-hidden", this.visible || this.decor);
    this.badge.textContent = unread > 99 ? "99+" : unread ? String(unread) : "";
    this.badge.classList.toggle("sp-hidden", !unread);
  }
  // ---------- 通知横幅 ----------
  /** 新消息横幅：手机打开时显示在屏幕顶部，收起时显示在窗口右上角。点击打开对应会话。 */
  notify(title, text, onOpen, appName2 = "消息") {
    const fill = (el2) => el2.replaceChildren(h("span", { class: "sp-banner-app" }, appName2), h("b", null, title), h("span", { class: "sp-banner-text" }, text));
    if (this.visible && !this.locked) {
      fill(this.bannerEl);
      this.bannerEl.onclick = () => {
        this.bannerEl.classList.remove("sp-show");
        onOpen();
      };
      this.bannerEl.classList.add("sp-show");
      clearTimeout(this.bannerTimer);
      this.bannerTimer = setTimeout(() => this.bannerEl.classList.remove("sp-show"), 4e3);
    } else if (!this.visible) {
      fill(this.outerBanner);
      this.outerBanner.onclick = () => {
        this.outerBanner.classList.add("sp-hidden");
        this.show();
        this.unlock();
        onOpen();
      };
      this.outerBanner.classList.remove("sp-hidden");
      clearTimeout(this.outerTimer);
      this.outerTimer = setTimeout(() => this.outerBanner.classList.add("sp-hidden"), 5e3);
    } else if (this.locked) {
      this.lock();
    }
    if (this.decor) this.lock();
  }
  // ---------- 视图 ----------
  /** 换聊天时整体重建。 */
  /** 换聊天或展开/合上时整体重建：已运行的 App 按原顺序重新打开首页 */
  rebuild(keepPages = true) {
    const snapshot = [...this.tasks.values()].filter((p) => p.appId !== "home").map((p) => ({
      appId: p.appId,
      pages: keepPages ? p.stack.slice(1).map((v) => v.factory).filter((f) => !!f) : [],
      detail: keepPages ? p.stack[0]?.detailFactory : void 0
    }));
    const mainId = this.mainPane?.appId;
    const sideId = this.sidePane?.appId;
    for (const p of this.tasks.values()) {
      p.clear();
      p.el.remove();
    }
    this.tasks.clear();
    this.mainPane = void 0;
    this.sidePane = null;
    this.ensureHome();
    for (const snap of snapshot) {
      const root = this.appRoot?.(snap.appId);
      if (!root) continue;
      try {
        const pane = this.openApp(snap.appId, root, { side: snap.appId === sideId });
        if (snap.detail) this.openDetail(pane, snap.detail);
        for (const f of snap.pages) this.openDetail(pane, f);
      } catch (e) {
        console.warn("[stphone] 恢复页面失败", e);
      }
    }
    const main = mainId ? this.tasks.get(mainId) : void 0;
    if (main) this.placePane(main, "main");
    else this.mainPane = this.tasks.get("home");
    this.syncSlots();
    this.layout();
    if (this.locked) this.lock();
  }
  relayoutPane(p) {
    const root = this.appRoot?.(p.appId);
    if (!root) return;
    const pages = p.stack.slice(1).map((v) => v.factory).filter((f) => !!f);
    const detail = p.stack[0]?.detailFactory;
    p.clear();
    p.wide = this.paneWidth(p) >= WIDE;
    p.push(root);
    if (detail) this.openDetail(p, detail);
    for (const f of pages) this.openDetail(p, f);
  }
  /**
   * 设置里的“实际看看”：暂时去主屏 / 锁屏 / 收起状态看效果。
   * 主屏会浮出“返回设置”，锁屏点一下解锁就回来，收起状态 3 秒后自动回来。
   */
  peek(kind) {
    const from = this.mainPane?.appId;
    if (kind === "lock") return this.lock();
    if (kind === "decor") {
      this.hide();
      if (!this.decor) this.toast("收起后只显示小图标（可以在“收起后”里改成摆件）");
      setTimeout(() => {
        if (!this.visible) {
          this.show();
          this.unlock();
        }
      }, 3e3);
      return;
    }
    this.goHome();
    this.screen.querySelector(".sp-peek-pill")?.remove();
    if (!from || from === "home") return;
    const pill = h(
      "button",
      {
        class: "sp-peek-pill",
        onclick: () => {
          pill.remove();
          const root = this.appRoot?.(from);
          if (root) this.openApp(from, root);
        }
      },
      icon("back", 14),
      "返回设置"
    );
    this.screen.append(pill);
    setTimeout(() => pill.remove(), 15e3);
  }
  /** 由 apps.ts 提供：App 的首页 */
  appRoot;
  update() {
    for (const p of this.tasks.values()) for (const v of p.stack) v.update?.();
    if (this.mainPane) this.renderRail();
  }
  /** 状态栏时间（剧情时间） */
  setTime(text) {
    const el2 = this.statusBar.querySelector(".sp-time");
    if (el2 && el2.textContent !== text) el2.textContent = text;
    this.syncBackTime(text);
  }
  /** 盖在整块屏幕上的一层（来电、通话），在锁屏之上 */
  overlay(el2) {
    this.screen.append(el2);
  }
  toast(text, ms = 2200) {
    this.toastEl.textContent = text;
    this.toastEl.classList.add("sp-show");
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toastEl.classList.remove("sp-show"), ms);
  }
  destroy() {
    for (const c of this.cleanups) c();
    this.root.remove();
    this.launcher.remove();
    this.outerBanner.remove();
  }
};

// src/core/bills.ts
var BILL_CATS = ["餐饮", "交通", "购物", "娱乐", "学习", "日用", "人情", "其他"];
function catOf2(label) {
  if (/红包/.test(label)) return "红包";
  if (/转账|收到 .* 的转账/.test(label)) return "转账";
  if (/送给/.test(label)) return "送礼";
  if (/购物退款/.test(label)) return "退款";
  if (/购物/.test(label)) return "购物";
  if (/修正/.test(label)) return "修正";
  return "其他";
}
function billRows(a, chat) {
  const w = walletState(a, chat);
  const tl = timeline(a, chat);
  const bySeq = new Map(a.events.map((e) => [e.seq, e.id]));
  const rows = w.ledger.filter((l) => l.label !== "初始余额").map((l, i) => ({ id: `w${i}_${l.seq}`, label: l.label, amount: l.delta, cat: catOf2(l.label), at: tl.at.get(bySeq.get(l.seq) ?? "") ?? tl.now.minutes, manual: false, ...l.status === "frozen" ? { frozen: true } : {} }));
  for (const b of a.bills?.items ?? []) {
    rows.push({ id: b.id, label: b.note || b.cat, amount: b.amount, cat: b.cat, at: b.at, manual: true });
  }
  const walletNotes = new Set((a.bills?.items ?? []).filter((b) => b.wallet).map((b) => `修正：记账·${b.note || b.cat}`));
  return rows.filter((r) => r.manual || !walletNotes.has(r.label)).sort((x, y) => y.at - x.at);
}
function monthKey(minutes) {
  const d = new Date(minutes * 6e4);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
function monthSummary(rows, month) {
  const list = rows.filter((r) => monthKey(r.at) === month && !r.frozen);
  const out = list.filter((r) => r.amount < 0).reduce((n, r) => n - r.amount, 0);
  const inc = list.filter((r) => r.amount > 0).reduce((n, r) => n + r.amount, 0);
  const m = /* @__PURE__ */ new Map();
  for (const r of list) if (r.amount < 0) m.set(r.cat, (m.get(r.cat) ?? 0) - r.amount);
  return { out, inc, cats: [...m.entries()].sort((x, y) => y[1] - x[1]), rows: list };
}

// src/ui/library.ts
var kindLabel = (k) => ASSET_KINDS.find((x) => x.id === k)?.label ?? "其他";
function thumb(id, cls = "sp-lib-img") {
  const el2 = h("span", { class: cls });
  void imageUrl(id).then((u) => u && (el2.style.backgroundImage = `url("${u}")`));
  return el2;
}
async function editAsset(phone, a, after) {
  const fields = [{ label: "名字", value: a.name }, ...a.kind === "sticker" ? [{ label: "表情含义（模型只看得到这个）", value: a.meaning ?? "" }] : []];
  const v = await sheet(phone, "编辑素材", fields, "保存", { label: "删除这张图片", key: "delete" });
  if (!v) return;
  if (v.at(-1) === "delete") {
    if (!confirm(`删除「${a.name}」？正在使用它的地方会恢复默认。`)) return;
    await deleteImage(a.id);
    phone.settings.stickers = phone.settings.stickers.filter((s) => s.id !== a.id);
    saveSettings();
  } else {
    await updateImage(a.id, { name: v[0] ?? a.name, ...a.kind === "sticker" ? { meaning: v[1] ?? "" } : {} });
    if (a.kind === "sticker") {
      const st = phone.settings.stickers.find((s) => s.id === a.id);
      if (st && v[1]?.trim()) st.meaning = v[1].trim().slice(0, 20);
      saveSettings();
    }
  }
  after();
}
async function uploadAssets(phone, kind, multiple = true) {
  try {
    return await pickImages(kind, multiple);
  } catch (e) {
    phone.toast(e.message);
    return [];
  }
}
function chooseImage(phone, kind, title = `选择${kindLabel(kind)}`, current) {
  return new Promise((resolve) => {
    const pane = phone.activePane;
    let showAll = false;
    const grid2 = h("div", { class: "sp-lib-grid" });
    const close = (v) => {
      mask.remove();
      resolve(v);
    };
    const render = async () => {
      const list = await listImages(showAll ? void 0 : kind);
      grid2.replaceChildren(
        h(
          "button",
          {
            class: "sp-lib-tile sp-lib-add",
            onclick: async () => {
              const ids = await uploadAssets(phone, kind);
              if (ids.length === 1) return close(ids[0]);
              void render();
            }
          },
          h("span", { class: "sp-lib-img" }, icon("plus", 24)),
          h("span", { class: "sp-lib-name" }, "上传新的")
        ),
        ...list.map((a) => {
          const tile = h(
            "button",
            { class: `sp-lib-tile${a.id === current ? " sp-on" : ""}`, title: `${a.name}（右键编辑）`, onclick: () => close(a.id) },
            thumb(a.id),
            h("span", { class: "sp-lib-name" }, a.name || "未命名"),
            showAll ? h("span", { class: "sp-lib-kind" }, kindLabel(a.kind)) : null
          );
          tile.addEventListener("contextmenu", (e) => {
            e.preventDefault();
            void editAsset(phone, a, () => void render());
          });
          return tile;
        })
      );
    };
    const mask = h(
      "div",
      { class: "sp-sheet-mask", onclick: (e) => e.target === mask && close(null) },
      h(
        "div",
        { class: "sp-sheet sp-lib-sheet", role: "dialog", "aria-label": title },
        h("div", { class: "sp-sheet-title sp-row-between" }, h("span", null, title), h("button", { class: "sp-mini-btn", onclick: (e) => (showAll = !showAll, e.currentTarget.textContent = showAll ? `只看${kindLabel(kind)}` : "全部素材", void render()) }, "全部素材")),
        grid2,
        h("p", { class: "sp-hint" }, "上传的图片会一直保存在这台设备的浏览器里，关掉网页也不会消失。右键图片可以改名或删除。"),
        h("div", { class: "sp-sheet-btns" }, h("button", { class: "sp-btn-plain", onclick: () => close(null) }, "取消"), current ? h("button", { class: "sp-btn-plain sp-danger", onclick: () => close("") }, "不用图片") : null)
      )
    );
    pane.el.append(mask);
    void render();
  });
}
function libraryView(phone) {
  let kind = "all";
  const tabs = h("div", { class: "sp-lib-tabs" });
  const grid2 = h("div", { class: "sp-lib-grid" });
  const usage = h("p", { class: "sp-hint" });
  const render = async () => {
    tabs.replaceChildren(
      ...[{ id: "all", label: "全部" }, ...ASSET_KINDS].map((k) => h("button", { class: `sp-chip${kind === k.id ? " sp-on" : ""}`, onclick: () => (kind = k.id, void render()) }, k.label))
    );
    const list = await listImages(kind === "all" ? void 0 : kind);
    grid2.replaceChildren(
      h(
        "button",
        {
          class: "sp-lib-tile sp-lib-add",
          onclick: async () => {
            let k = kind;
            if (k === "all") {
              const v = await sheet(phone, "上传到哪一类？", [{ label: `分类：${ASSET_KINDS.map((x) => x.label).join(" / ")}`, value: "壁纸" }], "选择图片");
              if (!v) return;
              k = ASSET_KINDS.find((x) => x.label === v[0]?.trim())?.id ?? "other";
            }
            const ids = await uploadAssets(phone, k);
            if (ids.length) phone.toast(`已保存 ${ids.length} 张`);
            void render();
          }
        },
        h("span", { class: "sp-lib-img" }, icon("plus", 24)),
        h("span", { class: "sp-lib-name" }, "上传")
      ),
      ...list.map(
        (a) => h("button", { class: "sp-lib-tile", title: "点击编辑", onclick: () => void editAsset(phone, a, () => void render()) }, thumb(a.id), h("span", { class: "sp-lib-name" }, a.name || "未命名"), kind === "all" ? h("span", { class: "sp-lib-kind" }, kindLabel(a.kind)) : null)
      )
    );
    try {
      const e = await navigator.storage?.estimate?.();
      usage.textContent = `共 ${list.length} 张${e?.usage ? `，本站已用约 ${(e.usage / 1024 / 1024).toFixed(1)}MB` : ""}。图片保存在这台设备的浏览器里，关掉网页不会消失；换电脑或清除网站数据前请先导出。`;
    } catch {
      usage.textContent = "";
    }
  };
  const el2 = h(
    "div",
    { class: "sp-app-screen" },
    nav(phone, "素材库"),
    h(
      "div",
      { class: "sp-app-body sp-form" },
      tabs,
      grid2,
      usage,
      h("div", { class: "sp-section-title" }, "备份与分享"),
      h("div", { class: "sp-cells sp-grouped sp-flush" }, h("button", { class: "sp-cell sp-cell-row", onclick: () => void exportPack(phone) }, h("span", { class: "sp-cell-text" }, "导出素材和装扮方案")), h("button", { class: "sp-cell sp-cell-row", onclick: () => void importPack(phone).then(render) }, h("span", { class: "sp-cell-text" }, "导入（别人分享的或自己备份的）"))),
      h("p", { class: "sp-hint" }, "导出的是一个 .json 文件，包含所有图片、表情含义和装扮方案。发给别人后，对方在这里导入就能用。")
    )
  );
  void render();
  return { el: el2 };
}
async function exportPack(phone) {
  const images = await exportImages();
  const pack = { format: "stphone-pack", v: 1, images, stickers: phone.settings.stickers, outfits: phone.settings.outfits };
  const blob = new Blob([JSON.stringify(pack)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `特蕾莎小手机素材-${(/* @__PURE__ */ new Date()).toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2e3);
  phone.toast(`已导出 ${images.length} 张图片、${phone.settings.outfits.length} 个装扮方案`);
}
function importPack(phone) {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return resolve();
      try {
        const pack = JSON.parse(await f.text());
        if (pack?.format !== "stphone-pack") throw new Error("不是小手机的素材包");
        const n = await importImages(Array.isArray(pack.images) ? pack.images : []);
        const s = phone.settings;
        for (const st of Array.isArray(pack.stickers) ? pack.stickers : []) if (st?.id && st.meaning && !s.stickers.some((x) => x.id === st.id)) s.stickers.push({ id: String(st.id), meaning: String(st.meaning).slice(0, 20) });
        let m = 0;
        for (const o of Array.isArray(pack.outfits) ? pack.outfits : []) {
          if (!o?.id || !o.theme || s.outfits.some((x) => x.id === o.id)) continue;
          s.outfits.push({ id: String(o.id), name: String(o.name ?? "导入的方案").slice(0, 20), theme: o.theme, created: Date.now() });
          m++;
        }
        saveSettings();
        phone.toast(`导入了 ${n} 张图片、${m} 个装扮方案`);
      } catch (e) {
        phone.toast(`导入失败：${e.message}`);
      }
      resolve();
    };
    input.click();
  });
}
var MEANING_CHIPS = ["开心", "大笑", "委屈", "哭哭", "生气", "无语", "害羞", "撒娇", "得意", "震惊", "疑惑", "思考", "困了", "摸鱼", "加油", "好的", "谢谢", "抱抱", "亲亲", "喜欢你", "晚安", "早安", "拜拜", "敷衍", "尴尬", "求求了"];
function askMeaning(phone, id, current = "") {
  return new Promise((resolve) => {
    const pane = phone.activePane;
    const input = h("input", { class: "sp-field", value: current, placeholder: "这个表情是什么意思？", maxlength: 20 });
    const close = (v) => {
      mask.remove();
      resolve(v);
    };
    const mask = h(
      "div",
      { class: "sp-sheet-mask", onclick: (e) => e.target === mask && close(null) },
      h(
        "div",
        { class: "sp-sheet", role: "dialog", "aria-label": "表情含义" },
        h("div", { class: "sp-sheet-title" }, "这个表情是什么意思？"),
        h("div", { class: "sp-meaning-head" }, thumb(id, "sp-lib-img sp-meaning-img"), h("p", { class: "sp-hint" }, "模型看不到图片，只能看到你写的含义，人物发表情时按含义来挑。可以点下面的常用词，也可以自己写。")),
        input,
        h("div", { class: "sp-chips" }, MEANING_CHIPS.map((c) => h("button", { class: "sp-chip", onclick: () => (input.value = c, input.focus()) }, c))),
        h("div", { class: "sp-sheet-btns" }, h("button", { class: "sp-btn-plain", onclick: () => close(null) }, "先不写（只自己看）"), h("button", { class: "sp-btn-primary", onclick: () => close(input.value.trim() || null) }, "保存"))
      )
    );
    pane.el.append(mask);
    input.focus();
  });
}
async function addStickers(phone) {
  const ids = await uploadAssets(phone, "sticker");
  let n = 0;
  for (const id of ids) {
    const meaning = await askMeaning(phone, id);
    if (meaning) {
      await updateImage(id, { meaning });
      phone.settings.stickers = [{ id, meaning: meaning.slice(0, 20) }, ...phone.settings.stickers.filter((s) => s.id !== id)];
      n++;
    }
  }
  saveSettings();
  return ids.length;
}
async function editMeaning(phone, id, current = "") {
  const meaning = await askMeaning(phone, id, current);
  if (!meaning) return null;
  await updateImage(id, { meaning });
  phone.settings.stickers = [{ id, meaning: meaning.slice(0, 20) }, ...phone.settings.stickers.filter((s) => s.id !== id)];
  saveSettings();
  return meaning;
}
async function myStickers(phone) {
  const lib = await listImages("sticker");
  const byId = new Map(phone.settings.stickers.map((s) => [s.id, s.meaning]));
  const out = lib.map((a) => ({ id: a.id, name: a.name, meaning: byId.get(a.id) ?? a.meaning ?? "" }));
  for (const s of phone.settings.stickers) if (!out.some((x) => x.id === s.id)) out.push({ id: s.id, name: s.meaning, meaning: s.meaning });
  return out;
}

// src/ui/colorwheel.ts
function hexToHsv(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const n = m ? parseInt(m[1], 16) : 0;
  const r = (n >> 16 & 255) / 255;
  const g = (n >> 8 & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let hh = 0;
  if (d) {
    if (max === r) hh = (g - b) / d % 6;
    else if (max === g) hh = (b - r) / d + 2;
    else hh = (r - g) / d + 4;
    hh *= 60;
    if (hh < 0) hh += 360;
  }
  return { h: hh, s: max ? d / max : 0, v: max };
}
function hsvToHex(hh, s, v) {
  const f = (n) => {
    const k = (n + hh / 60) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  const to = (x) => Math.round(x * 255).toString(16).padStart(2, "0");
  return `#${to(f(5))}${to(f(3))}${to(f(1))}`;
}
function parseColor(text) {
  const t = text.trim();
  const hex = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(t);
  if (hex) {
    const v = hex[1];
    return `#${v.length === 3 ? [...v].map((c) => c + c).join("") : v}`.toLowerCase();
  }
  const rgb = /^(?:rgb\()?\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*\)?$/i.exec(t);
  if (rgb) {
    const [r, g, b] = [rgb[1], rgb[2], rgb[3]].map((x) => clamp(Number(x), 0, 255));
    return `#${[r, g, b].map((x) => x.toString(16).padStart(2, "0")).join("")}`;
  }
  return null;
}
var SIZE = 180;
function colorWheel(opts) {
  let { h: hue, s: sat, v: val } = hexToHsv(opts.value);
  const canvas = h("canvas", { class: "sp-wheel", width: SIZE * 2, height: SIZE * 2, "aria-label": "颜色转盘" });
  const marker = h("span", { class: "sp-wheel-marker" });
  const bright = h("input", { type: "range", min: 0, max: 100, value: String(Math.round(val * 100)), class: "sp-wheel-bright", "aria-label": "明暗" });
  const hexIn = h("input", { class: "sp-wheel-hex", value: opts.value, maxlength: 20, "aria-label": "HEX 或 RGB", placeholder: "#rrggbb 或 r,g,b" });
  const chip = h("span", { class: "sp-wheel-chip" });
  const recentRow = h("div", { class: "sp-swatches sp-wheel-recent" });
  const draw = () => {
    const ctx2 = canvas.getContext("2d");
    if (!ctx2) return;
    const n = SIZE * 2;
    const img = ctx2.createImageData(n, n);
    const r0 = n / 2;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const dx = x - r0;
        const dy = y - r0;
        const d = Math.hypot(dx, dy);
        const i = (y * n + x) * 4;
        if (d > r0) continue;
        const hx = hsvToHex((Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360, d / r0, val);
        const c = parseInt(hx.slice(1), 16);
        img.data[i] = c >> 16 & 255;
        img.data[i + 1] = c >> 8 & 255;
        img.data[i + 2] = c & 255;
        img.data[i + 3] = d > r0 - 1 ? Math.round((r0 - d) * 255) : 255;
      }
    }
    ctx2.putImageData(img, 0, 0);
  };
  const sync = (fromText = false) => {
    const hex = hsvToHex(hue, sat, val);
    const a = hue * Math.PI / 180;
    marker.style.left = `${50 + Math.cos(a) * sat * 50}%`;
    marker.style.top = `${50 + Math.sin(a) * sat * 50}%`;
    marker.style.background = hex;
    chip.style.background = hex;
    bright.style.background = `linear-gradient(90deg, #000, ${hsvToHex(hue, sat, 1)})`;
    if (!fromText) hexIn.value = hex;
    opts.onInput(hex);
    return hex;
  };
  const pick = (e) => {
    const r = canvas.getBoundingClientRect();
    const dx = (e.clientX - r.left) / r.width - 0.5;
    const dy = (e.clientY - r.top) / r.height - 0.5;
    hue = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360;
    sat = clamp(Math.hypot(dx, dy) * 2, 0, 1);
    sync();
  };
  let dragging = false;
  canvas.addEventListener("pointerdown", (e) => {
    dragging = true;
    canvas.setPointerCapture(e.pointerId);
    pick(e);
    e.preventDefault();
    e.stopPropagation();
  });
  canvas.addEventListener("pointermove", (e) => dragging && pick(e));
  canvas.addEventListener("pointerup", () => {
    dragging = false;
    opts.onCommit(hsvToHex(hue, sat, val));
  });
  bright.addEventListener("input", () => {
    val = Number(bright.value) / 100;
    draw();
    sync();
  });
  bright.addEventListener("change", () => opts.onCommit(hsvToHex(hue, sat, val)));
  hexIn.addEventListener("change", () => {
    const c = parseColor(hexIn.value);
    if (!c) {
      hexIn.classList.add("sp-bad");
      return;
    }
    hexIn.classList.remove("sp-bad");
    ({ h: hue, s: sat, v: val } = hexToHsv(c));
    bright.value = String(Math.round(val * 100));
    draw();
    sync(true);
    opts.onCommit(c);
  });
  const renderRecent = (list) => recentRow.replaceChildren(
    ...list.map(
      (c) => h("button", {
        class: "sp-swatch",
        style: { background: c },
        "aria-label": `最近使用 ${c}`,
        onclick: (e) => {
          e.preventDefault();
          ({ h: hue, s: sat, v: val } = hexToHsv(c));
          bright.value = String(Math.round(val * 100));
          draw();
          sync();
          opts.onCommit(c);
        }
      })
    )
  );
  renderRecent(opts.recent);
  draw();
  sync();
  return h(
    "div",
    { class: "sp-wheel-box", onclick: (e) => e.stopPropagation() },
    h("div", { class: "sp-wheel-wrap" }, canvas, marker),
    h("div", { class: "sp-wheel-side" }, h("label", { class: "sp-wheel-label" }, "明暗", bright), h("div", { class: "sp-wheel-hexrow" }, chip, hexIn), opts.recent.length ? h("div", { class: "sp-wheel-label" }, "最近使用") : null, recentRow)
  );
}

// src/ui/split.ts
function split(phone, pane, placeholder, onChange = () => {
}) {
  const stack = [];
  const el2 = h("div", { class: "sp-detail" });
  const show = () => el2.replaceChildren(stack.at(-1)?.el ?? placeholder());
  const open = (factory, opts = {}) => {
    if (opts.replace) {
      for (const v of stack) v.destroy?.();
      stack.length = 0;
    }
    const prev = { creating: phone.creating, embedding: phone.embedding, close: phone.embedClose, back: phone.embedBack };
    phone.creating = pane;
    phone.embedding = true;
    phone.embedBack = stack.length > 0;
    phone.embedClose = () => {
      stack.pop()?.destroy?.();
      show();
      stack.at(-1)?.update?.();
      onChange();
    };
    try {
      const v = factory(phone);
      v.factory ??= factory;
      stack.push(v);
    } finally {
      phone.creating = prev.creating;
      phone.embedding = prev.embedding;
      phone.embedClose = prev.close;
      phone.embedBack = prev.back;
    }
    show();
    onChange();
  };
  show();
  return {
    el: el2,
    open,
    top: () => stack.at(-1),
    update: () => stack.length ? stack.at(-1).update?.() : show(),
    destroy: () => {
      for (const v of stack) v.destroy?.();
      stack.length = 0;
    },
    refresh: () => !stack.length && show(),
    clear: () => {
      for (const v of stack) v.destroy?.();
      stack.length = 0;
      show();
    }
  };
}

// src/core/weather.ts
var AVG = [4, 6, 11, 17, 22, 26, 29, 29, 25, 19, 13, 7];
var RAIN = [0.15, 0.2, 0.3, 0.35, 0.35, 0.45, 0.4, 0.35, 0.3, 0.2, 0.15, 0.15];
function rng(seed) {
  let h2 = 2166136261;
  for (const ch of seed) h2 = Math.imul(h2 ^ ch.charCodeAt(0), 16777619) >>> 0;
  return () => {
    h2 = Math.imul(h2 ^ h2 >>> 15, 2246822507) >>> 0;
    h2 = Math.imul(h2 ^ h2 >>> 13, 3266489909) >>> 0;
    return ((h2 ^= h2 >>> 16) >>> 0) / 4294967296;
  };
}
function weatherOn(place, minutes, story) {
  const p = parts(minutes);
  const r = rng(`${place}|${p.y}-${p.m}-${p.d}`);
  const avg = AVG[p.m - 1];
  const hi = Math.round(avg + 3 + (r() - 0.5) * 6);
  const lo = Math.round(hi - 6 - r() * 4);
  const x = r();
  const rain = RAIN[p.m - 1];
  let cond = x < rain * 0.6 ? "小雨" : x < rain * 0.85 ? p.m >= 6 && p.m <= 8 ? "雷阵雨" : "中雨" : x < rain ? "阴" : x < rain + 0.25 ? "多云" : x < rain + 0.3 && (p.m <= 2 || p.m >= 11) ? "雾" : "晴";
  if ((cond === "小雨" || cond === "中雨") && hi <= 3) cond = "雪";
  return { day: dayIndex(minutes), cond: story || cond, hi, lo, fromStory: !!story };
}
function forecast(place, minutes, days, storyToday) {
  const start2 = dayIndex(minutes) * 1440;
  return Array.from({ length: days }, (_, i) => weatherOn(place, start2 + i * 1440, i === 0 ? storyToday : void 0));
}
function weatherGlyph(cond) {
  if (/雪/.test(cond)) return "snow";
  if (/雷/.test(cond)) return "storm";
  if (/雨/.test(cond)) return "rain";
  if (/雾|霾/.test(cond)) return "fog";
  if (/云|阴/.test(cond)) return "cloud";
  return "sun";
}

// src/ui/time-views.ts
function now(phone) {
  const s = phone.app.state;
  return s ? storyNow(s, phone.app.chat()) : { minutes: Math.round(Date.now() / 6e4), source: "real" };
}
async function clockSheet(phone) {
  const t = now(phone);
  const p = parts(t.minutes);
  const v = await sheet(
    phone,
    "设置剧情时间",
    [
      { label: "日期（年-月-日）", value: dateStr(p), placeholder: "2026-03-07" },
      { label: "时间（时:分）", value: timeStr(p), placeholder: "21:30" },
      { label: "地点（可选）", value: t.place ?? "", placeholder: "例如：江南小城 / 学校宿舍" },
      { label: "天气（可选，留空则按季节生成）", value: t.weather ?? "", placeholder: "例如：小雨" },
      { label: "架空历法写法（可选）", value: t.label ?? "", placeholder: "例如：天启三年三月初七" }
    ],
    "保存"
  );
  if (!v) return;
  const minutes = toMinutes(v[0] ?? "", v[1] || "00:00");
  if (minutes === null) return phone.toast("日期或时间格式不对，例如 2026-03-07 和 21:30");
  const r = await phone.app.setClock({ minutes, place: v[2] ?? "", weather: v[3] ?? "", label: v[4] ?? "" });
  phone.toast(r.ok ? "剧情时间已更新" : r.reason);
}
var KIND_GLYPH = { plan: "clock", anniversary: "heart2", festival: "star", birthday: "cake", reminder: "note", activity: "sparkle", date: "heart", exam: "book", work: "bag", class: "book", shift: "clock" };
var FROM_LABEL = { user: "我添加的", story: "剧情里约好的", real: "节日", world: "世界书节日", person: "生日" };
var REPEAT_LABEL = { none: "", weekly: "每周", monthly: "每月", yearly: "每年" };
function calendarView(phone) {
  const app = phone.app;
  const pane = phone.creating;
  const wide = pane.width >= WIDE;
  const body = h("div", { class: "sp-app-body sp-cal" });
  let view = null;
  let selected = null;
  let mode = "month";
  let owner = "user";
  let weekOffset = 0;
  const dayPanel = h("div", { class: "sp-cal-daypanel" });
  const side = wide ? split(phone, pane, () => h("div", { class: "sp-app-body sp-cal sp-cal-side" }, dayPanel)) : null;
  const openEditor = (f) => side ? side.open(f, { replace: true }) : void pane.push(f);
  const add = (date) => openEditor(calEditView(null, date ?? selected ?? now(phone).minutes));
  const master = h(
    "div",
    { class: "sp-master" },
    nav(
      phone,
      "日历",
      h("button", { class: "sp-nav-btn", "aria-label": "回到今天", title: "回到今天", onclick: () => (view = null, selected = null, weekOffset = 0, render()) }, icon("calendar")),
      h("button", { class: "sp-nav-btn", "aria-label": "添加日程", title: "添加日程", onclick: () => mode === "week" ? openEditor(calEditView(null, weekStart(), { kind: "class", owner })) : add() }, icon("plus"))
    ),
    h(
      "div",
      { class: "sp-sq-seg sp-cal-seg" },
      h("button", { class: "sp-on", dataset: { m: "month" }, onclick: () => setMode("month") }, "月历"),
      h("button", { dataset: { m: "week" }, onclick: () => setMode("week") }, "课表 / 排班")
    ),
    body
  );
  const el2 = h("div", { class: `sp-app-screen${wide ? " sp-two-col sp-cal-wide" : ""}` }, master, side?.el ?? null);
  const setMode = (m) => {
    mode = m;
    for (const b of master.querySelectorAll(".sp-cal-seg button")) b.classList.toggle("sp-on", b.dataset.m === m);
    render();
  };
  const weekStart = () => {
    const t = now(phone).minutes;
    const d = Math.floor(t / 1440) * 1440;
    const wd = (parts(d).wd + 6) % 7;
    return d - wd * 1440 + weekOffset * 7 * 1440;
  };
  const renderWeek = (s) => {
    const chat = app.chat();
    const start2 = weekStart();
    const t = now(phone);
    const owners = [
      { id: "user", name: "我" },
      ...Object.values(s.people).filter((p) => s.contacts[p.id] && !p.status).map((p) => ({ id: p.id, name: s.contacts[p.id]?.remark || p.name }))
    ];
    const days = Array.from({ length: 7 }, (_, i) => start2 + i * 1440);
    const lists = days.map((d) => scheduleOn(s, chat, owner, d));
    const all = lists.flat();
    const mins = (x) => Number(x.split(":")[0]) * 60 + Number(x.split(":")[1]);
    const lo = Math.min(8 * 60, ...all.map((i) => mins(i.time)));
    const hi = Math.max(18 * 60, ...all.map((i) => mins(i.end)));
    const H = 0.9;
    const sp = parts(start2);
    const ep = parts(start2 + 6 * 1440);
    const grid2 = h(
      "div",
      { class: "sp-wk-grid", style: { height: `${(hi - lo) * H + 26}px` } },
      h("div", { class: "sp-wk-times" }, ...Array.from({ length: Math.ceil((hi - lo) / 60) + 1 }, (_, k) => h("span", { style: { top: `${26 + k * 60 * H}px` } }, `${Math.floor(lo / 60) + k}:00`))),
      ...days.map((d, i) => {
        const p = parts(d);
        const isToday = dayIndex(d) === dayIndex(t.minutes);
        return h(
          "div",
          { class: `sp-wk-col${isToday ? " sp-today" : ""}` },
          h("div", { class: "sp-wk-head" }, ["一", "二", "三", "四", "五", "六", "日"][i], h("small", null, `${p.m}/${p.d}`)),
          ...lists[i].map(
            (it) => h(
              "button",
              {
                class: `sp-wk-item sp-k-${it.kind}`,
                style: { top: `${26 + (mins(it.time) - lo) * H}px`, height: `${Math.max(18, (mins(it.end) - mins(it.time)) * H - 2)}px` },
                title: `${it.title} ${it.time}–${it.end}${it.place ? ` @${it.place}` : ""}`,
                onclick: () => openEditor(calEditView(it.id, d))
              },
              h("b", null, it.title),
              it.place ? h("span", null, it.place) : null
            )
          )
        );
      })
    );
    body.replaceChildren(
      h("div", { class: "sp-shop-tos sp-wk-owners" }, owners.map((o) => h("button", { class: `sp-chip${owner === o.id ? " sp-on" : ""}`, onclick: () => (owner = o.id, render()) }, o.name))),
      h(
        "div",
        { class: "sp-cal-head" },
        h("button", { class: "sp-nav-btn", "aria-label": "上一周", onclick: () => (weekOffset -= 1, render()) }, icon("back", 18)),
        h("div", { class: "sp-cal-title" }, `${sp.m}月${sp.d}日 – ${ep.m}月${ep.d}日`, h("small", null, weekOffset === 0 ? "本周" : weekOffset > 0 ? `${weekOffset} 周后` : `${-weekOffset} 周前`)),
        h("button", { class: "sp-nav-btn sp-flip", "aria-label": "下一周", onclick: () => (weekOffset += 1, render()) }, icon("chevron", 18))
      ),
      all.length ? grid2 : h("div", { class: "sp-cal-none" }, owner === "user" ? "还没有课表或排班。点右上角“+”添加，会每周重复。" : "还没有 TA 的课表或排班。"),
      h(
        "div",
        { class: "sp-api-row sp-wk-acts" },
        h("button", { class: "sp-btn-small", onclick: () => openEditor(calEditView(null, start2, { kind: "class", owner })) }, "＋ 加一节课"),
        h("button", { class: "sp-btn-small", onclick: () => openEditor(calEditView(null, start2, { kind: "shift", owner })) }, "＋ 加一个班次"),
        owner !== "user" ? h(
          "button",
          {
            class: "sp-btn-small",
            onclick: async (e) => {
              const b = e.currentTarget;
              b.textContent = "正在排…";
              const r = await app.generateSchedule(owner, start2);
              b.textContent = "按人设排一份";
              phone.toast(typeof r === "string" ? r : `排好了 ${r} 项，可以点开修改`);
            }
          },
          "按人设排一份"
        ) : null
      ),
      h("p", { class: "sp-hint" }, "课表和排班每周重复。人物回消息前会先看 TA 此刻是不是在上课、上班；你的课表只给你自己看，除非你分享给 TA。")
    );
  };
  const render = () => {
    const s = app.state;
    if (!s) return body.replaceChildren(h("div", { class: "sp-empty" }, "先在酒馆里打开一个聊天"));
    if (mode === "week") {
      renderWeek(s);
      if (wide) dayPanel.replaceChildren(h("div", { class: "sp-hint" }, "点左边的课程或班次，可以在这里修改。"));
      return;
    }
    const chat = app.chat();
    const t = now(phone);
    const today = dayIndex(t.minutes);
    const tp = parts(t.minutes);
    view ??= { y: tp.y, m: tp.m };
    const first = toMinutes(`${view.y}-${view.m}-1`);
    const startWd = parts(first).wd;
    const daysIn = new Date(Date.UTC(view.y, view.m, 0)).getUTCDate();
    const sel = selected ?? t.minutes;
    const opts = { real: phone.settings.festivals };
    const cells = [];
    for (let i = 0; i < startWd; i++) cells.push(h("span", { class: "sp-cal-cell sp-cal-pad" }));
    for (let d = 1; d <= daysIn; d++) {
      const m = first + (d - 1) * 1440;
      const items = itemsOn(s, chat, m, opts);
      const l = lunarOf(m);
      const fest = items.find((i) => i.kind === "festival" || i.kind === "birthday");
      const own = items.filter((i) => i.kind !== "festival" && i.kind !== "birthday");
      const sub = wide && own[0] ? own[0].title : fest ? fest.title : l ? l.dayNum === 1 ? l.month : l.day : "";
      const isToday = dayIndex(m) === today;
      const isSel = dayIndex(m) === dayIndex(sel);
      cells.push(
        h(
          "button",
          {
            class: `sp-cal-cell${isToday ? " sp-today" : ""}${isSel ? " sp-sel" : ""}${fest ? " sp-fest" : ""}${wide && own[0] ? " sp-has-own" : ""}`,
            title: "点一下查看，双击添加日程",
            onclick: () => {
              selected = m;
              render();
              side?.clear();
            },
            ondblclick: () => add(m)
          },
          h("span", { class: "sp-cal-num" }, String(d)),
          h("span", { class: "sp-cal-sub" }, sub.length > (wide ? 6 : 4) ? sub.slice(0, wide ? 6 : 4) : sub),
          items.some((i) => i.kind !== "festival") ? h("i", { class: "sp-cal-dot" }) : null
        )
      );
    }
    const sp = parts(sel);
    const sl = lunarOf(sel);
    const dayItems = itemsOn(s, chat, sel, opts);
    const editable = new Set(calendarItems(s, chat).map((i) => i.id));
    const who3 = (ids) => ids?.length ? `和 ${ids.map((x) => s.contacts[x]?.remark || s.people[x]?.name || "").filter(Boolean).join("、")}` : "";
    const itemRow = (it, when) => h(
      "li",
      null,
      h(
        "button",
        { class: "sp-row sp-row-compact sp-cal-item", onclick: () => editable.has(it.id) ? openEditor(calEditView(it.id, sel)) : phone.toast(it.from === "real" ? "节日不能修改" : it.from === "person" ? "生日在人物资料里改" : "这条不能修改") },
        h("span", { class: `sp-cal-ic sp-k-${it.kind}` }, icon(KIND_GLYPH[it.kind] ?? "clock", 16)),
        h(
          "div",
          { class: "sp-row-main" },
          h("div", { class: "sp-row-name" }, it.title),
          h("div", { class: "sp-row-sub" }, [when, it.time ? `${it.time}${it.end ? `–${it.end}` : ""}` : "", it.place ? `@${it.place}` : "", who3(it.people), REPEAT_LABEL[it.repeat], FROM_LABEL[it.from], it.note].filter(Boolean).join(" · "))
        ),
        editable.has(it.id) ? icon("chevron", 14) : null
      )
    );
    const soon = upcoming(s, chat, t.minutes, 30, opts).filter((u) => u.inDays > 0 || dayIndex(sel) !== today).slice(0, 12);
    const top = [
      t.source === "real" ? h("button", { class: "sp-cal-warn", onclick: () => void clockSheet(phone).then(render) }, "还不知道剧情时间，暂时按现实日期显示。点这里设置剧情时间") : null,
      h(
        "div",
        { class: "sp-cal-head" },
        h("button", { class: "sp-nav-btn", "aria-label": "上个月", onclick: () => (view = view.m === 1 ? { y: view.y - 1, m: 12 } : { y: view.y, m: view.m - 1 }, render()) }, icon("back", 18)),
        h("div", { class: "sp-cal-title" }, `${view.y}年${view.m}月`, t.label ? h("small", null, t.label) : null),
        h("button", { class: "sp-nav-btn sp-flip", "aria-label": "下个月", onclick: () => (view = view.m === 12 ? { y: view.y + 1, m: 1 } : { y: view.y, m: view.m + 1 }, render()) }, icon("chevron", 18))
      ),
      h("div", { class: "sp-cal-week" }, ["日", "一", "二", "三", "四", "五", "六"].map((x) => h("span", null, x))),
      h("div", { class: "sp-cal-grid" }, cells)
    ];
    const day = [
      h("div", { class: "sp-cal-day" }, `${sp.m}月${sp.d}日 ${WEEKDAYS[sp.wd]}`, sl ? h("span", null, `农历${sl.month}${sl.day}`) : null, h("button", { class: "sp-cal-add", onclick: () => add(sel) }, icon("plus", 14), "添加")),
      dayItems.length ? h("ul", { class: "sp-list sp-rounded" }, dayItems.map((i) => itemRow(i))) : h("button", { class: "sp-cal-none", onclick: () => add(sel) }, "这天没有安排，点这里添加"),
      soon.length ? h("div", { class: "sp-section-title" }, "接下来") : null,
      soon.length ? h(
        "ul",
        { class: "sp-list sp-rounded" },
        soon.map((u) => {
          const p = parts(u.minutes);
          return itemRow(u.item, u.inDays === 0 ? "今天" : u.inDays === 1 ? "明天" : `${p.m}月${p.d}日 ${WEEKDAYS[p.wd]}（${u.inDays} 天后）`);
        })
      ) : null
    ];
    if (wide) {
      body.replaceChildren(...nn(...top));
      dayPanel.replaceChildren(...nn(...day));
    } else body.replaceChildren(...nn(...top, ...day));
  };
  render();
  return {
    el: el2,
    update: () => {
      render();
      side?.update();
    },
    destroy: () => side?.destroy(),
    ...side ? { showDetail: (f) => side.open(f) } : {}
  };
}
function calEditView(itemId, date, preset = {}) {
  return (phone) => {
    const app = phone.app;
    const back = phone.backFn(phone.creating);
    const s = app.state;
    const it = itemId ? calendarItems(s, app.chat()).find((i) => i.id === itemId) : void 0;
    let kind = it?.kind ?? preset.kind ?? "activity";
    let owner = it?.owner ?? preset.owner ?? "user";
    const isSched = () => kind === "class" || kind === "shift";
    const people = new Set(it?.people ?? []);
    const dp = parts(date);
    const fullDate = it ? it.date.length === 5 ? `${dp.y}-${it.date}` : it.date : dateStr(dp);
    const title = h("input", { class: "sp-field sp-cal-title-in", placeholder: "标题，例如：和林澈去看比赛", value: it?.title ?? "" });
    const dateIn = h("input", { class: "sp-field", type: "date", value: fullDate });
    const allDay = !it?.time && !(preset.kind === "class" || preset.kind === "shift");
    const timeIn = h("input", { class: "sp-field", type: "time", value: it?.time ?? (isSched() ? "08:00" : "19:00") });
    const endIn = h("input", { class: "sp-field", type: "time", value: it?.end ?? (isSched() ? "09:40" : "") });
    const timeRow = h("div", { class: `sp-cal-times${allDay ? " sp-hidden" : ""}` }, h("label", { class: "sp-label" }, "开始", timeIn), h("label", { class: "sp-label" }, "结束（可选）", endIn));
    let isAllDay = allDay;
    const allDaySwitch = switchEl(allDay, (v) => (isAllDay = v, timeRow.classList.toggle("sp-hidden", v)));
    const place = h("input", { class: "sp-field", placeholder: "例如：市体育馆", value: it?.place ?? "" });
    const note = h("textarea", { class: "sp-field", rows: 2, placeholder: "备注（可选）", value: it?.note ?? "" });
    const repeat = h("select", { class: "sp-set-select" }, ["none", "weekly", "monthly", "yearly"].map((r) => h("option", { value: r, selected: (it?.repeat ?? (isSched() ? "weekly" : "none")) === r }, r === "none" ? "不重复" : REPEAT_LABEL[r])));
    const ownerBox = h("div", { class: "sp-cal-owner" });
    const drawOwner = () => {
      ownerBox.classList.toggle("sp-hidden", !isSched());
      ownerBox.replaceChildren(
        h("div", { class: "sp-label" }, "这是谁的课表 / 排班"),
        h(
          "div",
          { class: "sp-shop-tos" },
          h("button", { class: `sp-chip${owner === "user" ? " sp-on" : ""}`, onclick: () => (owner = "user", drawOwner()) }, "我"),
          ...Object.values(s.people).filter((p) => s.contacts[p.id] && !p.status).map((p) => h("button", { class: `sp-chip${owner === p.id ? " sp-on" : ""}`, onclick: () => (owner = p.id, drawOwner()) }, s.contacts[p.id]?.remark || p.name))
        )
      );
    };
    const tell = h("input", { type: "checkbox", class: "sp-check" });
    const kinds = h("div", { class: "sp-cal-kinds" });
    const drawKinds = () => kinds.replaceChildren(
      ...USER_KINDS.map(
        ([k, l]) => h(
          "button",
          {
            class: `sp-chip${k === kind ? " sp-on" : ""}`,
            onclick: () => {
              kind = k;
              if (k === "anniversary") repeat.value = "yearly";
              if (isSched()) {
                repeat.value = "weekly";
                if (isAllDay) allDaySwitch.click();
              }
              drawKinds();
              drawOwner();
            }
          },
          icon(KIND_GLYPH[k], 13),
          l
        )
      )
    );
    drawKinds();
    drawOwner();
    const contacts = Object.values(s.people).filter((p) => s.contacts[p.id] && !p.status);
    const peopleList = h(
      "div",
      { class: "sp-cal-people" },
      contacts.length ? contacts.map(
        (p) => h(
          "label",
          { class: "sp-cal-person" },
          h("input", { type: "checkbox", class: "sp-check", checked: people.has(p.id), onchange: (e) => e.target.checked ? people.add(p.id) : people.delete(p.id) }),
          pav(s, p.id, 26),
          h("span", null, s.contacts[p.id]?.remark || p.name)
        )
      ) : h("div", { class: "sp-hint" }, "还没有联系人")
    );
    const save = async () => {
      const input = {
        ...it ? { item: it.id } : {},
        title: title.value,
        date: dateIn.value,
        ...isAllDay ? {} : { time: timeIn.value, end: endIn.value },
        place: place.value,
        note: note.value,
        kind,
        repeat: repeat.value,
        people: [...people],
        ...isSched() ? { owner } : {}
      };
      const r = await app.addCalendar(input);
      if (!r.ok) return phone.toast(r.reason);
      if (tell.checked && people.size) {
        const p = parts(toMinutes(dateIn.value) ?? date);
        const desc = [`${p.m}月${p.d}日 ${WEEKDAYS[p.wd]}${isAllDay ? "" : ` ${timeIn.value}${endIn.value ? `–${endIn.value}` : ""}`}`, place.value ? `地点：${place.value}` : "", note.value].filter(Boolean).join("\n");
        for (const pid of people) await app.sendShare({ dm: pid }, { source: "calendar", title: title.value.trim(), desc });
        phone.toast(`已保存，并发给了 ${people.size} 个人`);
      } else phone.toast(it ? "已保存" : "已添加");
      back();
    };
    const el2 = h(
      "div",
      { class: "sp-app-screen" },
      nav(phone, it ? "编辑日程" : "新建日程", h("button", { class: "sp-nav-text", onclick: () => void save() }, it ? "保存" : "添加")),
      h(
        "div",
        { class: "sp-app-body sp-form sp-cal-edit" },
        title,
        kinds,
        ownerBox,
        h("div", { class: "sp-set-group" }, h("label", { class: "sp-set-row" }, h("span", { class: "sp-set-label" }, isSched() ? "从哪天开始" : "日期"), dateIn), h("div", { class: "sp-set-row" }, h("span", { class: "sp-set-label" }, "全天"), allDaySwitch), timeRow, h("div", { class: "sp-set-row" }, h("span", { class: "sp-set-label" }, "重复"), repeat)),
        h("label", { class: "sp-label" }, "地点", place),
        h("div", { class: "sp-label" }, "和谁一起"),
        peopleList,
        h("label", { class: "sp-check-row" }, tell, "保存后把日程发给选中的人（对方会看到并可能回复）"),
        note,
        h("p", { class: "sp-hint" }, "自己添加的日程不会随剧情回退消失。只有发给对方或在正文里提到，人物才知道这件事。"),
        it ? h(
          "button",
          {
            class: "sp-cell sp-danger",
            onclick: async () => {
              if (!confirm(`删除「${it.title}」？`)) return;
              phone.toast((await app.removeCalendar(it.id)).ok ? "已删除" : "删除失败");
              back();
            }
          },
          "删除日程"
        ) : null
      )
    );
    setTimeout(() => !it && title.focus(), 0);
    return { el: el2 };
  };
}
function tempAt(lo, hi, hour) {
  const x = Math.cos((hour - 14) / 24 * 2 * Math.PI);
  return Math.round(lo + (hi - lo) * (x + 1) / 2);
}
function weatherView(phone) {
  const body = h("div", { class: "sp-app-body sp-wx" });
  const el2 = h("div", { class: "sp-app-screen sp-wx-screen" }, nav(phone, "", h("button", { class: "sp-nav-btn", "aria-label": "修改地点和天气", title: "修改剧情时间、地点、天气", onclick: () => void clockSheet(phone) }, icon("edit"))), body);
  const render = () => {
    const t = now(phone);
    const p = parts(t.minutes);
    const place = t.place || "当前地点";
    const days = forecast(t.place ?? "", t.minutes, 7, t.weather);
    const today = days[0];
    const cur2 = tempAt(today.lo, today.hi, p.hh + p.mm / 60);
    const night = p.hh < 6 || p.hh >= 19;
    el2.dataset.sky = `${weatherGlyph(String(today.cond))}${night ? "-night" : ""}`;
    const hours = Array.from({ length: 12 }, (_, i) => {
      const hh = (p.hh + i) % 24;
      const d = days[p.hh + i >= 24 ? 1 : 0];
      return h("div", { class: "sp-wx-hour" }, h("span", null, i === 0 ? "现在" : `${hh}时`), icon(weatherGlyph(String(d.cond)), 20), h("b", null, `${tempAt(d.lo, d.hi, hh)}°`));
    });
    const lo = Math.min(...days.map((d) => d.lo));
    const hi = Math.max(...days.map((d) => d.hi));
    body.replaceChildren(
      h("div", { class: "sp-wx-top" }, h("div", { class: "sp-wx-place" }, place), h("div", { class: "sp-wx-temp" }, `${cur2}°`), h("div", { class: "sp-wx-cond" }, String(today.cond)), h("div", { class: "sp-wx-range" }, `最高 ${today.hi}° 最低 ${today.lo}°`)),
      h("p", { class: "sp-wx-note" }, t.source === "real" ? "还不知道剧情时间和地点，暂时按现实日期估算。点右上角可以设置。" : !t.place ? "正文里还没提到地点，点右上角可以补上。" : ""),
      h("div", { class: "sp-wx-card" }, h("div", { class: "sp-wx-card-title" }, today.fromStory ? "今天的天气来自剧情" : "逐小时预报"), h("div", { class: "sp-wx-hours" }, hours)),
      h(
        "div",
        { class: "sp-wx-card" },
        h("div", { class: "sp-wx-card-title" }, "7 天预报"),
        days.map((d, i) => {
          const dp = parts(d.day * 1440);
          const left = (d.lo - lo) / Math.max(1, hi - lo) * 100;
          const width = (d.hi - d.lo) / Math.max(1, hi - lo) * 100;
          return h(
            "div",
            { class: "sp-wx-day" },
            h("span", { class: "sp-wx-dname" }, i === 0 ? "今天" : WEEKDAYS[dp.wd].replace("星期", "周")),
            h("span", { class: "sp-wx-dic" }, icon(weatherGlyph(String(d.cond)), 18)),
            h("span", { class: "sp-wx-lo" }, `${d.lo}°`),
            h("span", { class: "sp-wx-bar" }, h("i", { style: { left: `${left}%`, width: `${Math.max(8, width)}%` } })),
            h("span", { class: "sp-wx-hi" }, `${d.hi}°`)
          );
        })
      ),
      h("p", { class: "sp-wx-note" }, "天气按剧情日期和地点生成，同一天打开不会变；正文里写了天气就以正文为准。")
    );
  };
  render();
  return { el: el2, update: render, dark: true };
}

// src/ui/square-app.ts
var TABS = [
  { id: "home", name: "首页", glyph: "home" },
  { id: "trends", name: "热搜", glyph: "fire" },
  { id: "notices", name: "通知", glyph: "bell" },
  { id: "dms", name: "私信", glyph: "mail" },
  { id: "me", name: "我", glyph: "me" }
];
function compact(n) {
  if (n >= 1e8) return `${(n / 1e8).toFixed(1).replace(/\.0$/, "")}亿`;
  if (n >= 1e4) return `${(n / 1e4).toFixed(1).replace(/\.0$/, "")}万`;
  return String(n);
}
function agoLabel(min) {
  if (min < 1) return "刚刚";
  if (min < 60) return `${min}分钟`;
  if (min < 1440) return `${Math.floor(min / 60)}小时`;
  return `${Math.floor(min / 1440)}天`;
}
function ctxOf(phone) {
  const s = phone.app.state;
  if (!s) return null;
  const st = phone.app.square();
  const tl = timeline(s, phone.app.chat());
  const when = (p) => {
    const t = tl.at.get(p.id);
    if (tl.now.source === "real" || t === void 0) return agoLabel(p.ago);
    const at = t - p.ago;
    const d = tl.now.minutes - at;
    return d < 60 * 24 ? agoLabel(Math.max(0, d)) : chatTimeLabel(at, tl.now.minutes);
  };
  return { phone, s, st, when };
}
function aav(c, id, size = 40) {
  if (id === "user") return avatar(c.s.sqMe?.name || "我", size, c.s.sqMe?.avatar ?? c.s.me?.avatar);
  const acc = c.st.accounts.get(id);
  if (acc?.person && acc.open) return pav(c.s, acc.person, size);
  return avatar(acc?.name ?? "?", size);
}
var push = (c, f) => c.phone.openDetail(c.phone.activePane, f);
async function setList(c, key, id, on) {
  const cur2 = c.s.sqMe?.[key] ?? [];
  const r = await c.phone.app.setSqMe({ [key]: on ? [...cur2, id] : cur2.filter((x) => x !== id) });
  if (!r.ok) return c.phone.toast(r.reason);
  if (key === "blocked" && on && c.st.following.has(id)) await c.phone.app.sqFollow(id, false);
  c.phone.toast(on ? key === "muted" ? "已静音，不再显示 TA 的帖子" : "已屏蔽，TA 不能再和你互动" : key === "muted" ? "已取消静音" : "已取消屏蔽");
}
function accountMenu(c, anchor, id, extra = []) {
  const muted = c.s.sqMe?.muted?.includes(id);
  const blocked = c.s.sqMe?.blocked?.includes(id);
  const h_ = `@${sqHandle(c.s, c.st, id)}`;
  popMenu(c.phone, c.phone.activePane, anchor, [
    ...extra,
    ...id === "user" ? [] : [
      { label: `${muted ? "取消静音" : "静音"} ${h_}`, glyph: "minus", run: () => void setList(c, "muted", id, !muted) },
      { label: `${blocked ? "取消屏蔽" : "屏蔽"} ${h_}`, glyph: "close", danger: !blocked, run: () => (blocked || confirm(`屏蔽 ${h_}？TA 将不能再和你互动，也不会出现在你的时间线里。`)) && void setList(c, "blocked", id, !blocked) }
    ]
  ]);
}
function openAccount(c, id) {
  if (id === "user") return push(c, sqMeView);
  push(c, accountView(id));
}
function richText(c, text) {
  const el2 = h("div", { class: "sp-sq-text" });
  const re = /(#[^\s#＃,，。.!！?？]{1,24}#?)|(@[A-Za-z0-9_一-龥]{1,24})/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > last) el2.append(text.slice(last, m.index));
    if (m[1]) {
      const tag = m[1].replace(/^#|#$/g, "");
      el2.append(h("button", { class: "sp-sq-tag", onclick: (e) => (e.stopPropagation(), push(c, topicView(tag))) }, m[1]));
    } else el2.append(h("b", { class: "sp-sq-at" }, m[2]));
    last = m.index + m[0].length;
  }
  if (last < text.length) el2.append(text.slice(last));
  return el2;
}
function quoteEmbed(c, p) {
  if (!p) return h("div", { class: "sp-sq-quote sp-sq-gone" }, "这条帖子已不可见");
  return h(
    "button",
    { class: "sp-sq-quote", onclick: (e) => (e.stopPropagation(), push(c, postView(p.id))) },
    h("div", { class: "sp-sq-head" }, aav(c, p.author, 18), h("b", null, sqName(c.s, c.st, p.author)), h("span", { class: "sp-sq-handle" }, `@${sqHandle(c.s, c.st, p.author)} · ${c.when(p)}`)),
    h("div", { class: "sp-sq-text" }, p.text),
    p.trans ? h("div", { class: "sp-sq-trans" }, p.trans) : null,
    p.image ? h("div", { class: "sp-sq-img sp-sq-img-sm" }, icon("photo", 16), h("span", null, p.image)) : null
  );
}
async function compose(c, opts = {}) {
  if (!c.s.sqMe?.name) {
    c.phone.toast("先设置你的广场账号");
    return void push(c, sqSetupView);
  }
  const title = opts.replyTo ? `回复 @${sqHandle(c.s, c.st, opts.replyTo.author)}` : opts.quote ? "引用转发" : "发帖";
  const ref = opts.replyTo ?? opts.quote;
  const v = await sheet(
    c.phone,
    title,
    [
      { label: ref ? `「${ref.text.slice(0, 40)}${ref.text.length > 40 ? "…" : ""}」` : "有什么新鲜事？", multiline: true, placeholder: opts.replyTo ? "发布你的回复" : "可以用 #话题# 和 @网名" },
      { label: "配图（可选，用文字描述）", placeholder: "例如：凌晨两点的便利店" }
    ],
    opts.replyTo ? "回复" : "发布"
  );
  if (!v) return;
  const r = await c.phone.app.sqPost({ text: v[0] ?? "", image: v[1] ?? "", ...opts.replyTo ? { replyTo: opts.replyTo.id } : {}, ...opts.quote ? { quote: opts.quote.id } : {} });
  if (!r.ok) c.phone.toast(r.reason);
}
function postEl(c, p, opts = {}) {
  const app = c.phone.app;
  const acc = c.st.accounts.get(p.author);
  const liked = p.likes.has("user");
  const reposted = p.reposts.has("user");
  const parent = p.replyTo ? c.st.posts.get(p.replyTo) : void 0;
  let showTrans = c.phone.settings.square.autoTranslate;
  const transBox = h("div", { class: `sp-sq-trans${showTrans ? "" : " sp-hidden"}` }, p.trans ?? "");
  const transBtn = p.trans ? h(
    "button",
    {
      class: "sp-sq-transbtn",
      onclick: (e) => {
        e.stopPropagation();
        showTrans = !showTrans;
        transBox.classList.toggle("sp-hidden", !showTrans);
        transBtn.textContent = showTrans ? "收起翻译" : `翻译自${LANGS[p.lang] ?? p.lang}`;
      }
    },
    showTrans ? "收起翻译" : `翻译自${LANGS[p.lang] ?? p.lang}`
  ) : null;
  const act = (glyph, n, on, label, run, cls = "") => {
    const btn = h("button", { class: `sp-sq-act ${cls}${on ? " sp-on" : ""}`, "aria-label": label, onclick: (e) => (e.stopPropagation(), run(btn)) }, icon(glyph, 17), h("span", null, n ? compact(n) : ""));
    return btn;
  };
  const share = () => openShare(c.phone, {
    source: "square",
    title: `${sqName(c.s, c.st, p.author)}的帖子`,
    desc: [p.text, p.trans ? `（翻译：${p.trans}）` : "", p.image ? `[图片：${p.image}]` : ""].filter(Boolean).join("\n"),
    author: `${sqName(c.s, c.st, p.author)} @${sqHandle(c.s, c.st, p.author)}`,
    ref: p.id
  });
  const el2 = h(
    "article",
    { class: `sp-sq-post${opts.big ? " sp-sq-big" : ""}`, onclick: () => !opts.big && push(c, postView(p.id)) },
    opts.by ? h("div", { class: "sp-sq-by" }, icon("repost", 13), `${opts.by === "user" ? "你" : sqName(c.s, c.st, opts.by)} 转发了`) : null,
    h(
      "div",
      { class: "sp-sq-row" },
      h("button", { class: "sp-sq-av", "aria-label": `${sqName(c.s, c.st, p.author)}的主页`, onclick: (e) => (e.stopPropagation(), openAccount(c, p.author)) }, aav(c, p.author, opts.big ? 46 : 40)),
      h(
        "div",
        { class: "sp-sq-main" },
        h(
          "div",
          { class: "sp-sq-head" },
          h("b", { class: "sp-sq-name" }, sqName(c.s, c.st, p.author)),
          acc?.verified ? h("span", { class: "sp-sq-verified", title: "认证账号" }, icon("verified", 14)) : null,
          h("span", { class: "sp-sq-handle" }, `@${sqHandle(c.s, c.st, p.author)}`),
          h("span", { class: "sp-sq-time" }, `· ${c.when(p)}`),
          h(
            "button",
            {
              class: "sp-sq-more-btn",
              "aria-label": "更多",
              onclick: (e) => {
                e.stopPropagation();
                const copy = { label: "复制文字", glyph: "copy", run: () => void navigator.clipboard?.writeText([p.text, p.trans ?? ""].filter(Boolean).join("\n")).then(() => c.phone.toast("已复制"), () => c.phone.toast("复制失败")) };
                const fav = { label: "收藏", glyph: "star", run: () => void app.addFav({ kind: "square", title: `${sqName(c.s, c.st, p.author)} @${sqHandle(c.s, c.st, p.author)}`, desc: [p.text, p.trans ? `（翻译：${p.trans}）` : "", p.image ? `[图片：${p.image}]` : ""].filter(Boolean).join("\n"), ref: p.id }).then((r) => c.phone.toast(r.ok ? "已收藏" : r.reason)) };
                if (p.author === "user")
                  accountMenu(c, e.currentTarget, "user", [copy, fav, { label: "删除", glyph: "trash", danger: true, run: () => confirm("删除这条帖子？只从你的手机上移除，已经看到的人可能还记得。") && void app.deleteMessage(p.id) }]);
                else accountMenu(c, e.currentTarget, p.author, [copy, fav]);
              }
            },
            icon("more", 16)
          )
        ),
        parent && !opts.noReplyTag ? h("div", { class: "sp-sq-replying" }, "回复 ", h("b", null, `@${sqHandle(c.s, c.st, parent.author)}`)) : null,
        p.text ? richText(c, p.text) : null,
        transBtn,
        transBox,
        p.image ? h("div", { class: "sp-sq-img" }, icon("photo", 22), h("span", null, p.image)) : null,
        p.quote ? quoteEmbed(c, c.st.posts.get(p.quote)) : null,
        h(
          "div",
          { class: "sp-sq-acts" },
          act("comment", p.replies.length, false, "评论", () => void compose(c, { replyTo: p })),
          act(
            "repost",
            repostCount(p) + p.quotes.length,
            reposted,
            "转发",
            (btn) => popMenu(c.phone, c.phone.activePane, btn, [
              { label: reposted ? "取消转发" : "转发", glyph: "repost", run: () => void app.sqToggle("repost", p.id).then((r) => !r.ok && c.phone.toast(r.reason)) },
              { label: "引用", glyph: "quote", run: () => void compose(c, { quote: p }) }
            ]),
            "sp-sq-rt"
          ),
          act("heart2", likeCount(p), liked, liked ? "取消喜欢" : "喜欢", () => void app.sqToggle("like", p.id), "sp-sq-like"),
          act("share", 0, false, "分享", share)
        )
      )
    )
  );
  return el2;
}
function busyRow(text) {
  return h("div", { class: "sp-sq-loading" }, h("span", { class: "sp-typing-dots" }, h("i"), h("i"), h("i")), text);
}
function awaitRow(c, label, run) {
  return h("div", { class: "sp-sq-await" }, h("span", null, label), h("button", { class: "sp-btn-small", onclick: run }, "看看反应"));
}
function sqSetupView(phone) {
  const back = phone.backFn(phone.creating);
  const me = phone.app.state?.sqMe;
  let avatarId = me?.avatar ?? "";
  const name = h("input", { class: "sp-field", placeholder: "例如：今天也不想上班", value: me?.name ?? "" });
  const handle = h("input", { class: "sp-field", placeholder: "英文或拼音，例如 sleepy_cat", value: me?.handle ?? "" });
  const bio = h("textarea", { class: "sp-field", rows: 3, placeholder: "一句话介绍自己（可选）", value: me?.bio ?? "" });
  const avBox = h("button", { class: "sp-sq-setup-av", "aria-label": "更换头像" });
  const syncAv = () => avBox.replaceChildren(avatar(name.value || "我", 72, avatarId || null), h("span", null, "换头像"));
  avBox.addEventListener("click", async () => {
    const id = await chooseImage(phone, "avatar", "广场头像", avatarId || null);
    if (id !== null) {
      avatarId = id;
      syncAv();
    }
  });
  name.addEventListener("input", syncAv);
  syncAv();
  const el2 = h(
    "div",
    { class: "sp-app-screen" },
    nav(phone, me?.name ? "编辑资料" : "创建广场账号"),
    h(
      "div",
      { class: "sp-app-body sp-form" },
      h("p", { class: "sp-hint" }, "广场是公开平台，用网名，不用加好友。路人不知道你是谁，除非剧情里公开过。"),
      avBox,
      h("label", { class: "sp-label" }, "网名", name),
      h("label", { class: "sp-label" }, "用户名 @", handle),
      h("label", { class: "sp-label" }, "简介", bio),
      h(
        "button",
        {
          class: "sp-btn-primary",
          onclick: async () => {
            const r = await phone.app.setSqMe({ name: name.value, handle: handle.value, bio: bio.value, avatar: avatarId });
            if (!r.ok) return phone.toast(r.reason);
            back();
          }
        },
        "保存"
      )
    )
  );
  return { el: el2 };
}
function squareApp(phone) {
  const pane = phone.creating;
  const app = phone.app;
  const wide = pane.width >= WIDE;
  let tab = "home";
  let feedMode = "for";
  let autoTried = false;
  const body = h("div", { class: "sp-app-body sp-sq-body" });
  const right = h("div", { class: "sp-nav-right" });
  const title = h("div", { class: "sp-nav-title" });
  const tabs = h("nav", { class: "sp-tabbar sp-sq-tabbar" });
  const fab = h("button", { class: "sp-sq-fab", "aria-label": "发帖", title: "发帖" }, icon("plus", 24));
  const master = h(
    "div",
    { class: "sp-master sp-sq-master" },
    h("header", { class: "sp-nav sp-nav-plain" }, h("button", { class: "sp-nav-btn", "aria-label": "返回主屏幕", onclick: () => pane.pop() }, icon("back")), title, right),
    body,
    fab,
    tabs
  );
  const side = wide ? split(phone, pane, () => sidePanel(phone, () => (tab = "trends", render()))) : null;
  const el2 = h("div", { class: `sp-app-screen sp-sq${wide ? " sp-two-col" : ""}` }, master, side?.el ?? null);
  const open = (f) => side ? side.open(f) : void pane.push(f);
  const refreshBtn = (label, run) => h("button", { class: "sp-nav-btn", title: `${label}（调用一次模型）`, "aria-label": label, onclick: run }, icon("refresh"));
  const render = () => {
    const c = ctxOf(phone);
    const keep = body.scrollTop;
    right.replaceChildren();
    const unseen = c ? visibleNotices(c).filter((n) => n.seq > (c.s.sqMe?.seenSeq ?? 0)).length : 0;
    tabs.replaceChildren(
      ...TABS.map(
        (t) => h(
          "button",
          { class: `sp-tab${t.id === tab ? " sp-on" : ""}`, dataset: { tab: t.id }, onclick: () => (tab = t.id, body.scrollTop = 0, render()) },
          icon(t.glyph, 22),
          h("span", null, t.name),
          t.id === "notices" && unseen && tab !== "notices" ? h("i", { class: "sp-badge" }, String(Math.min(unseen, 99))) : null
        )
      )
    );
    title.textContent = TABS.find((t) => t.id === tab).name === "首页" ? "广场" : TABS.find((t) => t.id === tab).name;
    fab.onclick = () => c && void compose(c);
    fab.classList.toggle("sp-hidden", tab === "dms" || tab === "notices");
    if (!c) return body.replaceChildren(h("div", { class: "sp-empty" }, app.loadError ? `存档无法读取：${app.loadError}` : "先在酒馆里打开一个聊天"));
    if (!c.s.sqMe?.name) {
      body.replaceChildren(
        h(
          "div",
          { class: "sp-sq-welcome" },
          h("div", { class: "sp-sq-logo" }, icon("square", 40)),
          h("h2", null, "欢迎来到广场"),
          h("p", null, "这里有来自各地的人：路人、营销号、外国网友，还有你认识的人的账号。不用加好友，想看就看，想说就说。"),
          h("button", { class: "sp-btn-primary", onclick: () => open(sqSetupView) }, "创建我的网名账号")
        )
      );
      fab.classList.add("sp-hidden");
      return;
    }
    const st = c.st;
    if (tab === "home") {
      right.append(refreshBtn("刷新首页", () => void app.sqGenerate("feed")));
      const seg = h(
        "div",
        { class: "sp-sq-seg" },
        h("button", { class: feedMode === "for" ? "sp-on" : "", onclick: () => (feedMode = "for", render()) }, "推荐"),
        h("button", { class: feedMode === "following" ? "sp-on" : "", onclick: () => (feedMode = "following", render()) }, "关注")
      );
      const items = st.feed.filter((f) => !hiddenFor(c.s, st.posts.get(f.post)) && !(f.by && f.by !== "user" && (c.s.sqMe?.muted?.includes(f.by) || c.s.sqMe?.blocked?.includes(f.by)))).filter((f) => feedMode === "for" || f.post && (st.following.has(st.posts.get(f.post).author) || st.posts.get(f.post).author === "user" || f.by && (st.following.has(f.by) || f.by === "user")));
      const busy = app.sqBusy.has(app.sqBusyKey("feed"));
      const waiting = [...app.sqAwaiting].filter((id) => st.posts.get(id)?.author === "user");
      body.replaceChildren(
        ...nn(
          seg,
          ...waiting.map((id) => awaitRow(c, "你的帖子还没人看到", () => void app.sqGenerate("react", { post: id }))),
          ...[...app.sqBusy].filter((k) => k.startsWith("sq:react:")).map(() => busyRow("大家正在看你的帖子…")),
          busy ? busyRow("正在加载新内容…") : null,
          ...items.length ? items.slice(0, 80).map((f) => postEl(c, st.posts.get(f.post), f.by ? { by: f.by } : {})) : [h("div", { class: "sp-empty" }, feedMode === "following" ? "关注的人还没有发帖。去推荐里逛逛，点头像关注感兴趣的人。" : busy ? "" : "还没有内容，点右上角刷新看看。")]
        )
      );
      if (!autoTried && !st.posts.size && !busy) {
        autoTried = true;
        void app.sqGenerate("feed");
      }
    } else if (tab === "trends") {
      right.append(refreshBtn("刷新热搜", () => void app.sqGenerate("trends")));
      const busy = app.sqBusy.has(app.sqBusyKey("trends"));
      body.replaceChildren(
        ...nn(
          busy ? busyRow("热搜更新中…") : null,
          st.trends.length ? h(
            "ol",
            { class: "sp-sq-trends" },
            st.trends.map(
              (t, i) => h(
                "li",
                null,
                h(
                  "button",
                  { class: "sp-sq-trend", onclick: () => open(topicView(t.tag)) },
                  h("span", { class: `sp-sq-rank${i < 3 ? " sp-top" : ""}` }, String(i + 1)),
                  h("div", { class: "sp-sq-trend-main" }, h("div", { class: "sp-sq-trend-tag" }, `#${t.tag}#`, t.story ? h("span", { class: "sp-sq-hot" }, "剧情") : null), t.desc ? h("div", { class: "sp-row-sub" }, t.desc) : null),
                  h("span", { class: "sp-sq-heat" }, compact(t.heat))
                )
              )
            )
          ) : h("div", { class: "sp-empty" }, busy ? "" : "还没有热搜，点右上角刷新。")
        )
      );
    } else if (tab === "notices") {
      app.markSqSeen();
      const label = { like: "喜欢了你的帖子", reply: "回复了你", repost: "转发了你的帖子", quote: "引用了你的帖子", follow: "关注了你", dm: "给你发了私信" };
      const glyph = { like: "heart2", reply: "comment", repost: "repost", quote: "quote", follow: "userplus", dm: "mail" };
      body.replaceChildren(
        visibleNotices(c).length ? h(
          "ul",
          { class: "sp-sq-notices" },
          visibleNotices(c).slice(0, 100).map((n) => {
            const p = n.post ? st.posts.get(n.post) : void 0;
            return h(
              "li",
              null,
              h(
                "button",
                { class: `sp-sq-notice sp-sq-n-${n.kind}`, onclick: () => n.kind === "dm" ? open(sqDmView(n.actor)) : n.kind === "follow" ? openAccount(c, n.actor) : p && open(postView(p.id)) },
                h("span", { class: "sp-sq-nicon" }, icon(glyph[n.kind], 18)),
                h("div", { class: "sp-sq-nmain" }, aav(c, n.actor, 30), h("div", null, h("b", null, sqName(c.s, st, n.actor)), ` ${label[n.kind]}`), p && n.kind !== "like" && n.kind !== "repost" ? h("div", { class: "sp-row-sub" }, p.text) : p ? h("div", { class: "sp-row-sub" }, st.posts.get(p.id)?.text ?? "") : null)
              )
            );
          })
        ) : h("div", { class: "sp-empty" }, "还没有通知。发帖、回复别人，就会有人注意到你。")
      );
    } else if (tab === "dms") {
      const convs = [...st.dms.entries()].sort((x, y) => y[1].at(-1).seq - x[1].at(-1).seq);
      body.replaceChildren(
        convs.length ? h(
          "ul",
          { class: "sp-list" },
          convs.map(([id, evs]) => {
            const last = evs.at(-1);
            return h(
              "li",
              null,
              h(
                "button",
                { class: "sp-row", onclick: () => open(sqDmView(id)) },
                aav(c, id, 44),
                h("div", { class: "sp-row-main" }, h("div", { class: "sp-row-title" }, sqName(c.s, st, id), h("span", { class: "sp-sq-handle" }, ` @${sqHandle(c.s, st, id)}`)), h("div", { class: "sp-row-sub" }, `${last.actor === "user" ? "你：" : ""}${String(last.payload.text ?? "")}`))
              )
            );
          })
        ) : h("div", { class: "sp-empty" }, "没有私信。在别人的主页点“私信”就能聊，不用加好友。")
      );
    } else {
      right.append(h("button", { class: "sp-nav-btn", "aria-label": "设置与隐私", title: "设置与隐私", onclick: () => open(sqSettingsView) }, icon("gear")));
      body.replaceChildren(profileEl(c, "user"));
    }
    body.scrollTop = keep;
    pane.el.style.setProperty("--sq-fs", `${phone.settings.square.fontSize}px`);
  };
  render();
  return {
    el: el2,
    update: () => {
      render();
      side?.update();
    },
    destroy: () => side?.destroy(),
    get detailFactory() {
      return side?.top()?.factory;
    },
    ...side ? { showDetail: (f) => side.open(f) } : {}
  };
}
function profileEl(c, id) {
  const app = c.phone.app;
  const st = c.st;
  const acc = st.accounts.get(id);
  const me = id === "user";
  const posts = [...st.posts.values()].filter((p) => p.author === id).sort((x, y) => y.seq - x.seq);
  const reposts = st.feed.filter((f) => f.by === id);
  const items = [...posts.filter((p) => !p.replyTo).map((p) => ({ post: p.id, seq: p.seq })), ...reposts].sort((x, y) => y.seq - x.seq);
  const replies = posts.filter((p) => p.replyTo);
  const following = st.following.has(id);
  const followersN = me ? st.followers.size : followerCount(st, id);
  const followingN = me ? st.following.size : (acc?.baseFollowing ?? 0) + (st.followers.has(id) ? 1 : 0);
  let showReplies = false;
  const list = h("div", { class: "sp-sq-list" });
  const fill = () => list.replaceChildren(
    ...(showReplies ? replies.map((p) => ({ post: p.id, seq: p.seq })) : items).map((f) => postEl(c, st.posts.get(f.post), f.by && f.by !== st.posts.get(f.post).author ? { by: f.by } : {}))
  );
  const tabs = h(
    "div",
    { class: "sp-sq-seg" },
    h("button", { class: "sp-on", onclick: (e) => (showReplies = false, tabSel(e), fill()) }, "帖子"),
    h("button", { onclick: (e) => (showReplies = true, tabSel(e), fill()) }, "回复")
  );
  const tabSel = (e) => {
    for (const b of tabs.children) b.classList.toggle("sp-on", b === e.currentTarget);
  };
  fill();
  const busy = app.sqBusy.has(app.sqBusyKey("account", id));
  return h(
    "div",
    { class: "sp-sq-profile" },
    h("div", { class: "sp-sq-banner", style: { background: `linear-gradient(135deg, hsl(${[...id].reduce((n, ch) => n + ch.charCodeAt(0), 0) % 360} 55% 70%), hsl(${([...id].reduce((n, ch) => n + ch.charCodeAt(0), 0) + 60) % 360} 50% 55%))` } }),
    h(
      "div",
      { class: "sp-sq-pf-head" },
      h("div", { class: "sp-sq-pf-av" }, aav(c, id, 72)),
      me ? h("button", { class: "sp-btn-small", onclick: () => push(c, sqSetupView) }, "编辑资料") : h(
        "div",
        { class: "sp-sq-pf-btns" },
        h("button", { class: "sp-btn-small", "aria-label": "更多", onclick: (e) => accountMenu(c, e.currentTarget, id) }, icon("more", 16)),
        c.s.sqMe?.blocked?.includes(id) ? null : h("button", { class: "sp-btn-small", "aria-label": "私信", onclick: () => push(c, sqDmView(id)) }, icon("mail", 16)),
        h("button", { class: `sp-btn-small${following ? "" : " sp-sq-follow"}`, onclick: () => void app.sqFollow(id, !following).then((r) => !r.ok && c.phone.toast(r.reason)) }, following ? "已关注" : "关注")
      )
    ),
    h("div", { class: "sp-sq-pf-name" }, sqName(c.s, st, id), acc?.verified ? h("span", { class: "sp-sq-verified" }, icon("verified", 16)) : null),
    h("div", { class: "sp-sq-handle" }, `@${sqHandle(c.s, st, id)}`, !me && st.followers.has(id) ? h("span", { class: "sp-sq-tagchip" }, "关注了你") : null),
    (me ? c.s.sqMe?.bio : acc?.bio) ? h("div", { class: "sp-sq-bio" }, (me ? c.s.sqMe?.bio : acc?.bio) ?? "") : null,
    acc ? h(
      "div",
      { class: "sp-sq-pf-meta" },
      acc.region ? h("span", null, icon("location", 13), acc.region) : null,
      h("span", null, icon("globe", 13), LANGS[acc.lang] ?? acc.lang),
      acc.person && acc.open ? h("span", null, icon("person", 13), `${c.s.people[acc.person]?.name ?? ""} 的账号`) : null
    ) : null,
    h("div", { class: "sp-sq-pf-counts" }, h("span", null, h("b", null, compact(followingN)), " 正在关注"), h("span", null, h("b", null, compact(followersN)), " 关注者")),
    tabs,
    busy ? busyRow("正在加载 TA 的帖子…") : null,
    list,
    !me && !busy && posts.length < 3 ? h("button", { class: "sp-btn-plain sp-sq-more", onclick: () => void app.sqGenerate("account", { account: id }) }, "查看更早的帖子") : null,
    me && !items.length ? h("div", { class: "sp-empty" }, "还没有发过帖子") : null
  );
}
function sqMeView(phone) {
  const body = h("div", { class: "sp-app-body sp-sq-body" });
  const el2 = h("div", { class: "sp-app-screen sp-sq" }, nav(phone, "我的主页"), body);
  const render = () => {
    const c = ctxOf(phone);
    body.replaceChildren(c ? profileEl(c, "user") : h("div"));
  };
  render();
  return { el: el2, update: render };
}
function accountView(id) {
  return (phone) => {
    let tried = false;
    const body = h("div", { class: "sp-app-body sp-sq-body" });
    const title = h("div", { class: "sp-nav-title" });
    const el2 = h("div", { class: "sp-app-screen sp-sq" }, nav(phone, title), body);
    const render = () => {
      const c = ctxOf(phone);
      if (!c) return;
      const keep = body.scrollTop;
      title.textContent = sqName(c.s, c.st, id);
      body.replaceChildren(profileEl(c, id));
      body.scrollTop = keep;
      if (!tried && c.st.accounts.has(id) && [...c.st.posts.values()].filter((p) => p.author === id).length < 2) {
        tried = true;
        void phone.app.sqGenerate("account", { account: id }, true);
      }
    };
    render();
    return { el: el2, update: render };
  };
}
function postView(postId) {
  return (phone) => {
    const body = h("div", { class: "sp-app-body sp-sq-body" });
    const el2 = h("div", { class: "sp-app-screen sp-sq" }, nav(phone, "帖子"), body);
    const render = () => {
      const c = ctxOf(phone);
      if (!c) return;
      const p = c.st.posts.get(postId);
      if (!p) return body.replaceChildren(h("div", { class: "sp-empty" }, "这条帖子已不可见"));
      const keep = body.scrollTop;
      const chain = [];
      let cur2 = p.replyTo ? c.st.posts.get(p.replyTo) : void 0;
      while (cur2 && chain.length < 6) {
        chain.unshift(cur2);
        cur2 = cur2.replyTo ? c.st.posts.get(cur2.replyTo) : void 0;
      }
      const replies = p.replies.map((r) => c.st.posts.get(r)).filter((r) => r && !hiddenFor(c.s, r));
      const app = phone.app;
      const waiting = app.sqAwaiting.has(p.id);
      const busy = app.sqBusy.has(app.sqBusyKey("react", p.id));
      body.replaceChildren(
        ...nn(
          ...chain.map((x) => h("div", { class: "sp-sq-thread" }, postEl(c, x, { noReplyTag: true }))),
          postEl(c, p, { big: true }),
          h("div", { class: "sp-sq-stats" }, h("span", null, h("b", null, compact(repostCount(p))), " 转发"), h("span", null, h("b", null, String(p.quotes.length)), " 引用"), h("span", null, h("b", null, compact(likeCount(p))), " 喜欢")),
          h("button", { class: "sp-sq-replybar", onclick: () => void compose(c, { replyTo: p }) }, aav(c, "user", 28), h("span", null, "发布你的回复")),
          waiting ? awaitRow(c, "还没人回应", () => void app.sqGenerate("react", { post: p.id })) : null,
          busy ? busyRow("有人在输入…") : null,
          ...replies.map((r) => {
            const sub = r.replies.map((x) => c.st.posts.get(x)).filter(Boolean).slice(0, 3);
            return h("div", { class: "sp-sq-reply" }, postEl(c, r, { noReplyTag: true }), ...sub.map((x) => h("div", { class: "sp-sq-subreply" }, postEl(c, x, { noReplyTag: true }))));
          }),
          p.quotes.length ? h("div", { class: "sp-sq-section" }, "引用") : null,
          ...p.quotes.map((q) => c.st.posts.get(q)).filter((x) => !!x).map((q) => postEl(c, q))
        )
      );
      body.scrollTop = keep;
    };
    render();
    return { el: el2, update: render };
  };
}
function topicView(tag) {
  return (phone) => {
    let tried = false;
    const body = h("div", { class: "sp-app-body sp-sq-body" });
    const el2 = h(
      "div",
      { class: "sp-app-screen sp-sq" },
      nav(phone, `#${tag}#`, h("button", { class: "sp-nav-btn", "aria-label": "加载更多", title: "加载更多（调用一次模型）", onclick: () => void phone.app.sqGenerate("topic", { tag }) }, icon("refresh"))),
      body
    );
    const render = () => {
      const c = ctxOf(phone);
      if (!c) return;
      const keep = body.scrollTop;
      const t = c.st.trends.find((x) => x.tag === tag);
      const posts = [...c.st.posts.values()].filter((p) => !hiddenFor(c.s, p) && (p.tags.includes(tag) || p.text.includes(`#${tag}`))).sort((x, y) => likeCount(y) + y.seq * 3 - (likeCount(x) + x.seq * 3));
      const busy = phone.app.sqBusy.has(phone.app.sqBusyKey("topic", tag));
      body.replaceChildren(
        ...nn(
          h("div", { class: "sp-sq-topic-head" }, h("div", { class: "sp-sq-topic-tag" }, icon("hash", 20), tag), t ? h("div", { class: "sp-row-sub" }, [t.desc, t.heat ? `热度 ${compact(t.heat)}` : ""].filter(Boolean).join(" · ")) : null),
          h("button", { class: "sp-btn-plain sp-sq-join", onclick: () => void compose(c).then(() => 0) }, `参与话题`),
          busy ? busyRow("正在加载话题…") : null,
          ...posts.length ? posts.map((p) => postEl(c, p)) : [h("div", { class: "sp-empty" }, busy ? "" : "还没有相关帖子")]
        )
      );
      body.scrollTop = keep;
      if (!tried && posts.length < 3 && !busy) {
        tried = true;
        void phone.app.sqGenerate("topic", { tag }, true);
      }
    };
    render();
    return { el: el2, update: render };
  };
}
function sqDmView(id) {
  return (phone) => {
    const list = h("div", { class: "sp-app-body sp-msgs sp-sq-dm" });
    const input = h("input", { class: "sp-input", placeholder: "发私信", "aria-label": "私信内容" });
    const title = h("div", { class: "sp-nav-title" });
    const send = async () => {
      const t = input.value.trim();
      if (!t) return;
      const r = await phone.app.sqDm(id, t);
      if (!r.ok) return phone.toast(r.reason);
      input.value = "";
    };
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        void send();
      }
    });
    const el2 = h("div", { class: "sp-app-screen sp-sq" }, nav(phone, title), list, h("div", { class: "sp-composer" }, input, h("button", { class: "sp-send", "aria-label": "发送", onclick: () => void send() }, icon("send", 18))));
    const render = () => {
      const c = ctxOf(phone);
      if (!c) return;
      const app = phone.app;
      title.textContent = sqName(c.s, c.st, id);
      const evs = c.st.dms.get(id) ?? [];
      const acc = c.st.accounts.get(id);
      list.replaceChildren(
        ...nn(
          h("button", { class: "sp-sq-dm-head", onclick: () => openAccount(c, id) }, aav(c, id, 56), h("b", null, sqName(c.s, c.st, id)), h("span", { class: "sp-sq-handle" }, `@${sqHandle(c.s, c.st, id)}`), acc?.bio ? h("span", { class: "sp-row-sub" }, acc.bio) : null),
          ...evs.map((e) => {
            const mine = e.actor === "user";
            const trans = e.payload.trans ? String(e.payload.trans) : "";
            return h("div", { class: `sp-msg${mine ? " sp-mine" : ""}` }, h("div", { class: "sp-bubble" }, String(e.payload.text ?? ""), trans ? h("div", { class: "sp-sq-trans" }, trans) : null));
          }),
          app.sqAwaiting.has(id) ? awaitRow(c, "对方还没回", () => void app.sqGenerate("dm", { account: id })) : null,
          app.sqBusy.has(app.sqBusyKey("dm", id)) ? busyRow("对方正在输入…") : null
        )
      );
      list.scrollTop = list.scrollHeight;
    };
    render();
    return { el: el2, update: render };
  };
}
function visibleNotices(c) {
  const pref = c.phone.settings.square;
  const me = c.s.sqMe;
  return c.st.notices.filter(
    (n) => pref.notify[n.kind] !== false && !me?.muted?.includes(n.actor) && !me?.blocked?.includes(n.actor) && (!pref.notifyFollowingOnly || c.st.following.has(n.actor)) && !(n.post && c.st.posts.get(n.post) && hiddenFor(c.s, c.st.posts.get(n.post)))
  );
}
function sidePanel(phone, moreTrends) {
  const c = ctxOf(phone);
  if (!c || !c.s.sqMe?.name) return h("div", { class: "sp-empty" }, "展开后，帖子、主页和私信会在这一栏打开");
  const st = c.st;
  const suggest = [...st.accounts.values()].filter((x) => !st.following.has(x.id) && !c.s.sqMe?.blocked?.includes(x.id) && !c.s.sqMe?.muted?.includes(x.id)).sort((x, y) => Number(!!y.person) - Number(!!x.person) || y.baseFollowers - x.baseFollowers).slice(0, 5);
  const open = (f) => phone.openDetail(phone.activePane, f);
  return h(
    "div",
    { class: "sp-app-body sp-sq-side" },
    h(
      "section",
      { class: "sp-sq-card" },
      h("h3", null, "热搜"),
      st.trends.length ? st.trends.slice(0, 6).map(
        (t, i) => h("button", { class: "sp-sq-side-trend", onclick: () => open(topicView(t.tag)) }, h("span", { class: "sp-row-sub" }, `${i + 1} · ${t.story ? "剧情相关" : "热门"}`), h("b", null, `#${t.tag}#`), h("span", { class: "sp-row-sub" }, `${compact(t.heat)} 热度`))
      ) : h("p", { class: "sp-row-sub" }, "还没有热搜"),
      h("button", { class: "sp-sq-card-more", onclick: moreTrends }, "显示更多")
    ),
    suggest.length ? h(
      "section",
      { class: "sp-sq-card" },
      h("h3", null, "推荐关注"),
      suggest.map(
        (x) => h(
          "div",
          { class: "sp-sq-side-acc" },
          h("button", { class: "sp-sq-side-who", onclick: () => open(accountView(x.id)) }, aav(c, x.id, 36), h("span", null, h("b", null, x.name), h("small", null, `@${x.handle}`))),
          h("button", { class: "sp-btn-small sp-sq-follow", onclick: () => void phone.app.sqFollow(x.id, true) }, "关注")
        )
      )
    ) : null,
    h("p", { class: "sp-sq-side-foot" }, "点开的帖子、主页和私信会在这一栏显示。")
  );
}
function sqSettingsView(phone) {
  const app = phone.app;
  const body = h("div", { class: "sp-app-body sp-form sp-sq-settings" });
  const el2 = h("div", { class: "sp-app-screen sp-sq" }, nav(phone, "设置与隐私"), body);
  const pref = phone.settings.square;
  const save = () => (saveSettings(), app.emit());
  const section = (title, ...rows) => h("section", { class: "sp-set-section" }, h("div", { class: "sp-section-title" }, title), h("div", { class: "sp-set-group" }, rows));
  const row = (label, control, note) => h("div", { class: "sp-set-row" }, h("span", { class: "sp-set-label" }, label, note ? h("small", null, note) : null), control);
  const select = (opts, get, set) => {
    const sel = h("select", { class: "sp-set-select" }, opts.map(([v, l]) => h("option", { value: v, selected: get() === v }, l)));
    sel.addEventListener("change", () => set(sel.value));
    return sel;
  };
  const link = (label, val, run) => h("button", { class: "sp-set-row sp-set-link", onclick: run }, h("span", { class: "sp-set-label" }, label), h("span", { class: "sp-cell-val" }, val), icon("chevron", 14));
  const render = () => {
    const me = app.state?.sqMe;
    if (!me) return body.replaceChildren(h("div", { class: "sp-empty" }, "先创建广场账号"));
    const setMe = (patch) => void app.setSqMe(patch).then((r) => !r.ok && phone.toast(r.reason));
    const notifyLabels = [["like", "喜欢"], ["repost", "转发"], ["reply", "回复"], ["quote", "引用"], ["follow", "新关注者"], ["dm", "私信"]];
    body.replaceChildren(
      section("你的账号", link("编辑资料", `${me.name} @${me.handle}`, () => phone.openDetail(phone.activePane, sqSetupView))),
      section(
        "隐私与安全",
        row("保护你的帖子", switchEl(!!me.locked, (v) => setMe({ locked: v })), "只有关注你的人能看到和互动，别人不能转发"),
        row("认识的人知道这是你", switchEl(!!me.public, (v) => setMe({ public: v })), "关掉 = 匿名小号，熟人刷到也认不出是你"),
        row("谁可以私信你", select([["all", "所有人"], ["following", "我关注的人"], ["none", "没有人"]], () => me.dmFrom ?? "all", (v) => setMe({ dmFrom: v }))),
        link("已静音的账号", String(me.muted?.length ?? 0), () => phone.openDetail(phone.activePane, listView("muted"))),
        link("已屏蔽的账号", String(me.blocked?.length ?? 0), () => phone.openDetail(phone.activePane, listView("blocked"))),
        link("静音词", String(me.mutedWords?.length ?? 0), () => phone.openDetail(phone.activePane, wordsView))
      ),
      section(
        "通知",
        ...notifyLabels.map(([k, l]) => row(l, switchEl(pref.notify[k], (v) => (pref.notify[k] = v, save())))),
        row("只看我关注的人", switchEl(pref.notifyFollowingOnly, (v) => (pref.notifyFollowingOnly = v, save())), "陌生人的互动不提醒")
      ),
      section(
        "内容偏好",
        row("自动显示翻译", switchEl(pref.autoTranslate, (v) => (pref.autoTranslate = v, save())), "外语帖子直接显示中文翻译"),
        row("外地 / 外国网友", select([["few", "很少"], ["some", "适中"], ["many", "很多"]], () => pref.foreign, (v) => (pref.foreign = v, save()))),
        row("每次刷新", select([["small", "少一点（省额度）"], ["medium", "适中"], ["large", "多一点"]], () => pref.batch, (v) => (pref.batch = v, save())))
      ),
      section(
        "显示",
        row(
          "字号",
          select([["13", "小"], ["14.5", "标准"], ["16", "大"], ["18", "特大"]], () => String(pref.fontSize), (v) => (pref.fontSize = Number(v), save()))
        )
      ),
      h("p", { class: "sp-set-note" }, "隐私设置、静音和屏蔽跟着这个聊天走；通知、翻译、显示设置所有聊天通用。")
    );
  };
  render();
  return { el: el2, update: render };
}
function listView(key) {
  return (phone) => {
    const body = h("div", { class: "sp-app-body" });
    const el2 = h("div", { class: "sp-app-screen sp-sq" }, nav(phone, key === "muted" ? "已静音的账号" : "已屏蔽的账号"), body);
    const render = () => {
      const c = ctxOf(phone);
      if (!c) return;
      const ids = c.s.sqMe?.[key] ?? [];
      body.replaceChildren(
        ids.length ? h(
          "ul",
          { class: "sp-list" },
          ids.map(
            (id) => h(
              "li",
              null,
              h(
                "div",
                { class: "sp-row" },
                aav(c, id, 40),
                h("div", { class: "sp-row-main" }, h("div", { class: "sp-row-title" }, sqName(c.s, c.st, id)), h("div", { class: "sp-row-sub" }, `@${sqHandle(c.s, c.st, id)}`)),
                h("button", { class: "sp-btn-small", onclick: () => void setList(c, key, id, false) }, key === "muted" ? "取消静音" : "取消屏蔽")
              )
            )
          )
        ) : h("div", { class: "sp-empty" }, key === "muted" ? "没有静音的账号。在帖子右上角的“···”里可以静音。" : "没有屏蔽的账号。在帖子或主页的“···”里可以屏蔽。")
      );
    };
    render();
    return { el: el2, update: render };
  };
}
function wordsView(phone) {
  const body = h("div", { class: "sp-app-body sp-form" });
  const input = h("input", { class: "sp-field", placeholder: "输入要静音的词，例如：剧透" });
  const el2 = h("div", { class: "sp-app-screen sp-sq" }, nav(phone, "静音词"), body);
  const words = () => phone.app.state?.sqMe?.mutedWords ?? [];
  const add = async () => {
    const w = input.value.trim();
    if (!w) return;
    const r = await phone.app.setSqMe({ mutedWords: [...words(), w] });
    if (!r.ok) return phone.toast(r.reason);
    input.value = "";
  };
  input.addEventListener("keydown", (e) => e.key === "Enter" && !e.isComposing && void add());
  const list = h("div", { class: "sp-sq-words" });
  body.append(h("p", { class: "sp-hint" }, "含有这些词的帖子和通知不会显示（不分大小写，原文和翻译都会检查）。"), h("div", { class: "sp-sq-word-add" }, input, h("button", { class: "sp-btn-primary", onclick: () => void add() }, "添加")), list);
  const render = () => list.replaceChildren(
    ...words().length ? words().map((w) => h("span", { class: "sp-sq-word" }, w, h("button", { "aria-label": `删除 ${w}`, onclick: () => void phone.app.setSqMe({ mutedWords: words().filter((x) => x !== w) }) }, icon("close", 11)))) : [h("div", { class: "sp-empty" }, "还没有静音词")]
  );
  render();
  return { el: el2, update: render };
}

// src/core/book.ts
function decodeText(buf) {
  if (buf[0] === 239 && buf[1] === 187 && buf[2] === 191) return new TextDecoder("utf-8").decode(buf.subarray(3));
  if (buf[0] === 255 && buf[1] === 254) return new TextDecoder("utf-16le").decode(buf.subarray(2));
  if (buf[0] === 254 && buf[1] === 255) return new TextDecoder("utf-16be").decode(buf.subarray(2));
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    try {
      return new TextDecoder("gb18030").decode(buf);
    } catch {
      return new TextDecoder("utf-8").decode(buf);
    }
  }
}
var CN_NUM = "0-9０-９零〇一二三四五六七八九十百千万两";
var HEADING = new RegExp(
  `^[ \\t　]*((第[${CN_NUM}]+[章节回卷部集篇幕话][^\\n]{0,30})|((序章|序言|楔子|引子|尾声|后记|番外|终章)[^\\n]{0,30})|((chapter|CHAPTER|Chapter)[ \\t]+[0-9IVXLC]+[^\\n]{0,40}))[ \\t　]*$`,
  "gm"
);
var CHUNK = 6e3;
function normalize(text) {
  return text.replace(/\r\n?/g, "\n").replace(/ /g, " ").replace(/\n[ \t　]*\n([ \t　]*\n)+/g, "\n\n").trim();
}
function splitChapters(raw) {
  const text = normalize(raw);
  const marks = [...text.matchAll(HEADING)].map((m) => ({ at: m.index, title: m[0].trim() }));
  const out = [];
  if (marks.length >= 2) {
    const pre = text.slice(0, marks[0].at).trim();
    if (pre.length > 50) out.push({ title: "开始", text: pre });
    marks.forEach((m, i) => {
      const end = i + 1 < marks.length ? marks[i + 1].at : text.length;
      const body = text.slice(m.at + m.title.length, end).replace(/^[ \t　]*\n/, "").trim();
      out.push({ title: m.title.slice(0, 40), text: body });
    });
    return out.filter((c) => c.text || c.title);
  }
  const paras = text.split(/\n+/);
  let cur2 = "";
  for (const p of paras) {
    if (cur2.length + p.length > CHUNK && cur2) {
      out.push({ title: `第 ${out.length + 1} 节`, text: cur2.trim() });
      cur2 = "";
    }
    cur2 += `${p}
`;
  }
  if (cur2.trim()) out.push({ title: `第 ${out.length + 1} 节`, text: cur2.trim() });
  return out.length ? out : [{ title: "正文", text }];
}
function guessTitle(fileName) {
  const base2 = fileName.replace(/\.[^.]+$/, "").trim();
  const m1 = /《([^》]+)》\s*(?:[(（]?作者[：:]?)?\s*([^)）]*)/.exec(base2);
  if (m1) return { title: m1[1].trim(), author: (m1[2] ?? "").replace(/[)）]$/, "").trim() };
  const m2 = /^(.+?)\s*(?:[-—_]|by)\s*(.+)$/i.exec(base2);
  if (m2 && m2[2].length <= 20) return { title: m2[1].trim(), author: m2[2].trim() };
  return { title: base2 || "未命名", author: "" };
}
function parseTxt(buf, fileName) {
  const text = decodeText(buf);
  const g = guessTitle(fileName);
  const top = text.slice(0, 500);
  const t = /^\s*《([^》\n]{1,40})》/.exec(top)?.[1];
  const head = /作者[：:]\s*([^\n]{1,20})/.exec(top);
  return { title: t?.trim() || g.title, author: head?.[1]?.trim() || g.author, chapters: splitChapters(text) };
}
function readZip(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (dv.getUint32(i, true) === 101010256) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("不是有效的 epub（zip）文件");
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = /* @__PURE__ */ new Map();
  const dec = new TextDecoder();
  for (let i = 0; i < count; i++) {
    if (dv.getUint32(p, true) !== 33639248) break;
    const method = dv.getUint16(p + 10, true);
    const compSize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = dec.decode(buf.subarray(p + 46, p + 46 + nameLen));
    const lNameLen = dv.getUint16(local + 26, true);
    const lExtraLen = dv.getUint16(local + 28, true);
    out.set(name, { name, method, compSize, offset: local + 30 + lNameLen + lExtraLen });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}
async function inflate(data) {
  const ds = new DecompressionStream("deflate-raw");
  const stream = new Blob([data]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
async function entryText(buf, zip, name) {
  const e = zip.get(name) ?? zip.get(decodeURIComponent(name));
  if (!e) return null;
  const raw = buf.subarray(e.offset, e.offset + e.compSize);
  const data = e.method === 0 ? raw : e.method === 8 ? await inflate(raw) : null;
  return data ? new TextDecoder().decode(data) : null;
}
var ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…", mdash: "—", ldquo: "“", rdquo: "”", lsquo: "‘", rsquo: "’" };
function htmlToText(html) {
  const body = /<body[^>]*>([\s\S]*)<\/body>/i.exec(html)?.[1] ?? html;
  const title = /<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i.exec(body)?.[1]?.replace(/<[^>]+>/g, "").trim() ?? "";
  const text = body.replace(/<(script|style)[\s\S]*?<\/\1>/gi, "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|h[1-6]|li|blockquote|section)>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, k) => k[0] === "#" ? String.fromCodePoint(k[1]?.toLowerCase() === "x" ? parseInt(k.slice(2), 16) : Number(k.slice(1))) : ENT[k.toLowerCase()] ?? m);
  return { title: decodeEnt(title), text: normalize(text) };
}
function decodeEnt(s) {
  return s.replace(/&([a-z]+);/gi, (m, k) => ENT[k.toLowerCase()] ?? m);
}
function resolvePath(base2, rel) {
  const parts2 = (base2.includes("/") ? base2.slice(0, base2.lastIndexOf("/") + 1) : "").concat(rel.split("#")[0]).split("/");
  const out = [];
  for (const p of parts2) {
    if (p === "..") out.pop();
    else if (p && p !== ".") out.push(p);
  }
  return out.join("/");
}
async function parseEpub(buf, fileName) {
  const zip = readZip(buf);
  const container = await entryText(buf, zip, "META-INF/container.xml");
  const opfPath = container ? /full-path="([^"]+)"/.exec(container)?.[1] : [...zip.keys()].find((k) => k.endsWith(".opf"));
  if (!opfPath) throw new Error("epub 里找不到目录文件");
  const opf = await entryText(buf, zip, opfPath) ?? "";
  const title = decodeEnt(/<dc:title[^>]*>([\s\S]*?)<\/dc:title>/i.exec(opf)?.[1]?.trim() ?? "") || guessTitle(fileName).title;
  const author = decodeEnt(/<dc:creator[^>]*>([\s\S]*?)<\/dc:creator>/i.exec(opf)?.[1]?.trim() ?? "");
  const manifest = /* @__PURE__ */ new Map();
  for (const m of opf.matchAll(/<item\b[^>]*>/gi)) {
    const id = /\bid="([^"]+)"/.exec(m[0])?.[1];
    const href = /\bhref="([^"]+)"/.exec(m[0])?.[1];
    if (id && href) manifest.set(id, resolvePath(opfPath, href));
  }
  const spine = [...opf.matchAll(/<itemref\b[^>]*idref="([^"]+)"/gi)].map((m) => manifest.get(m[1])).filter((x) => !!x);
  const chapters = [];
  for (const path of spine) {
    const html = await entryText(buf, zip, path);
    if (!html) continue;
    const { title: t, text } = htmlToText(html);
    if (text.length < 20 && !t) continue;
    const body = t && text.startsWith(t) ? text.slice(t.length).trim() : text;
    chapters.push({ title: (t || `第 ${chapters.length + 1} 节`).slice(0, 40), text: body });
  }
  if (!chapters.length) throw new Error("这本 epub 里没有读到正文");
  return { title, author, chapters };
}
async function parseBook(buf, fileName) {
  return /\.epub$/i.test(fileName) ? parseEpub(buf, fileName) : parseTxt(buf, fileName);
}

// src/ui/books.ts
var DB2 = "stphone-books";
var META = "meta";
var TEXT = "text";
var MAX_BOOK = 40 * 1024 * 1024;
var dbp2 = null;
function db2() {
  dbp2 ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB2, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(META, { keyPath: "id" });
      req.result.createObjectStore(TEXT, { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("无法打开书架"));
  });
  return dbp2;
}
function tx2(store, mode, fn) {
  return db2().then(
    (d) => new Promise((resolve, reject) => {
      const t = d.transaction(store, mode);
      const req = fn(t.objectStore(store));
      t.oncomplete = () => resolve(req ? req.result : void 0);
      t.onerror = () => reject(t.error ?? new Error("书架读写失败"));
    })
  );
}
async function listBooks() {
  const all = await tx2(META, "readonly", (s) => s.getAll()) ?? [];
  return all.sort((a, b) => b.opened - a.opened || b.added - a.added);
}
async function getBook(id) {
  return await tx2(META, "readonly", (s) => s.get(id));
}
async function getChapters(id) {
  const r = await tx2(TEXT, "readonly", (s) => s.get(id));
  return r?.chapters ?? [];
}
async function saveMeta(m) {
  await tx2(META, "readwrite", (s) => void s.put(m));
}
async function deleteBook(id) {
  await tx2(META, "readwrite", (s) => void s.delete(id));
  await tx2(TEXT, "readwrite", (s) => void s.delete(id));
}
async function importBook(file) {
  if (file.size > MAX_BOOK) throw new Error("文件太大了（最多 40 MB）");
  if (!/\.(txt|epub)$/i.test(file.name)) throw new Error("只支持 txt 和 epub");
  const buf = new Uint8Array(await file.arrayBuffer());
  const book = await parseBook(buf, file.name);
  const id = `bk_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const meta = {
    id,
    title: book.title.slice(0, 60),
    author: book.author.slice(0, 30),
    size: file.size,
    added: Date.now(),
    opened: 0,
    chapters: book.chapters.map((c) => c.title),
    progress: { ch: 0, ratio: 0 },
    marks: [],
    bookmarks: [],
    words: book.chapters.reduce((n, c) => n + c.text.length, 0)
  };
  await tx2(TEXT, "readwrite", (s) => void s.put({ id, chapters: book.chapters }));
  await saveMeta(meta);
  return meta;
}
function pickBookFiles() {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".txt,.epub,text/plain,application/epub+zip";
    input.multiple = true;
    input.style.display = "none";
    document.body.append(input);
    input.addEventListener("change", () => (resolve([...input.files ?? []]), input.remove()));
    input.click();
  });
}

// src/ui/webimg.ts
async function getJson(url) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 8e3);
  try {
    const r = await fetch(url, { signal: ctrl.signal });
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}
async function openverse(q) {
  const j = await getJson(`https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&page_size=6&mature=false`);
  return (j?.results ?? []).filter((r) => r?.thumbnail || r?.url).map((r) => ({ url: String(r.thumbnail || r.url), credit: `${r.creator ? `${r.creator} · ` : ""}${String(r.license ?? "").toUpperCase()} ${r.license_version ?? ""} · Openverse`.trim() }));
}
async function commons(q) {
  const j = await getJson(
    `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(`${q} filetype:bitmap`)}&gsrnamespace=6&gsrlimit=6&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=480&format=json&origin=*`
  );
  const pages = Object.values(j?.query?.pages ?? {});
  return pages.map((p) => p?.imageinfo?.[0]).filter((i) => i?.thumburl).map((i) => {
    const m = i.extmetadata ?? {};
    const artist = String(m.Artist?.value ?? "").replace(/<[^>]+>/g, "").trim();
    return { url: String(i.thumburl), credit: `${artist ? `${artist.slice(0, 30)} · ` : ""}${String(m.LicenseShortName?.value ?? "")} · Wikimedia Commons`.trim() };
  });
}
var cache = /* @__PURE__ */ new Map();
function searchImages(q) {
  const key = q.trim().toLowerCase();
  if (!cache.has(key))
    cache.set(
      key,
      (async () => {
        const a = await openverse(key);
        return a.length ? a : commons(key);
      })()
    );
  return cache.get(key);
}
async function fetchToLibrary(q, n, name) {
  const list = await searchImages(q);
  if (!list.length) return null;
  const pick = list[n % list.length];
  try {
    const r = await fetch(pick.url);
    if (!r.ok) return null;
    const blob = await r.blob();
    const type = blob.type && blob.type.startsWith("image/") ? blob.type : "image/jpeg";
    const file = new File([blob], `${name.slice(0, 20)}.${type.split("/")[1] ?? "jpg"}`, { type });
    const asset = await saveImage(file, "shop", name.slice(0, 30));
    await updateImage(asset, { meaning: `网络图片：${pick.credit}` });
    return { asset, credit: pick.credit, total: list.length };
  } catch {
    return null;
  }
}

// src/ui/shop-app.ts
var TABS2 = [
  { id: "home", name: "首页", glyph: "bag" },
  { id: "cart", name: "购物车", glyph: "cart" },
  { id: "orders", name: "订单", glyph: "box" }
];
var DEFAULT_CATS = ["零食", "美妆", "服饰", "数码", "家居", "书籍", "鲜花", "运动", "文具", "宠物"];
function ctxOf2(phone) {
  cur = phone;
  const s = phone.app.state;
  if (!s) return null;
  const w = walletState(s, phone.app.chat());
  return { phone, s, st: phone.app.shop(), w, money: (c) => formatMoney(c, w.currency) };
}
var go = (c, f) => {
  const phone = "phone" in c ? c.phone : c;
  phone.openDetail(phone.activePane, f);
};
var cur = null;
var loading = /* @__PURE__ */ new Set();
function webPic(el2, id, q, name) {
  const phone = cur;
  if (!phone || !phone.settings.webImages) return;
  const rec = phone.app.state?.shop?.images?.[id];
  if (rec) {
    void imageUrl(rec.asset).then((u) => {
      if (!u) return;
      el2.style.backgroundImage = `url("${u}")`;
      el2.classList.add("sp-has-img");
    });
    return;
  }
  if (loading.has(id)) return;
  loading.add(id);
  void fetchToLibrary(q, 0, name).then((r) => {
    if (r) void phone.app.setShopImage(id, { asset: r.asset, credit: r.credit, n: 0 });
  });
}
function pic(it, size = "md") {
  const base2 = avatarColor(it.category || it.name);
  const el2 = h(
    "div",
    { class: `sp-shop-pic sp-shop-pic-${size}`, style: { background: `linear-gradient(140deg, color-mix(in srgb, ${base2} 30%, #fff), color-mix(in srgb, ${base2} 65%, #fff))` } },
    icon("bag", size === "lg" ? 34 : size === "md" ? 24 : 18),
    size === "sm" ? null : h("span", null, it.image || it.name)
  );
  if (it.id) webPic(el2, it.id, it.imgq || it.name, it.name);
  return el2;
}
function stars(n) {
  return "★★★★★".slice(0, Math.round(n)) + "☆☆☆☆☆".slice(0, 5 - Math.round(n));
}
function soldLabel(n) {
  return n >= 1e4 ? `已售 ${(n / 1e4).toFixed(1).replace(/\.0$/, "")}万+` : `已售 ${n}`;
}
function card(c, it) {
  return h(
    "button",
    { class: "sp-shop-card", onclick: () => go(c, itemView(it.id)) },
    pic(it),
    h("div", { class: "sp-shop-card-name" }, it.name),
    it.reason ? h("div", { class: "sp-shop-reason" }, it.reason) : null,
    h("div", { class: "sp-shop-card-foot" }, h("b", { class: "sp-shop-price" }, c.money(it.price)), h("span", null, soldLabel(it.sold)))
  );
}
function grid(c, items, empty) {
  return items.length ? h("div", { class: "sp-shop-grid" }, items.map((it) => card(c, it))) : h("div", { class: "sp-empty" }, empty);
}
function busyRow2(text) {
  return h("div", { class: "sp-sq-loading" }, h("span", { class: "sp-typing-dots" }, h("i"), h("i"), h("i")), text);
}
function giftPicker(c) {
  const people = Object.values(c.s.people).filter((p) => c.s.contacts[p.id] && !p.status).map((p) => ({ id: p.id, name: c.s.contacts[p.id]?.remark || p.name }));
  if (!people.length) return c.phone.toast("还没有联系人");
  void pickPerson(c.phone, "给谁挑礼物？", people).then((id) => id && go(c, listView2("gift", id)));
}
function shopApp(phone) {
  const pane = phone.creating;
  const app = phone.app;
  const wide = pane.width >= WIDE;
  let tab = "home";
  let orderTab = "all";
  let autoTried = false;
  const body = h("div", { class: "sp-app-body sp-shop-body" });
  const right = h("div", { class: "sp-nav-right" });
  const title = h("div", { class: "sp-nav-title" });
  const tabs = h("nav", { class: "sp-tabbar sp-sq-tabbar" });
  const foot = h("div", { class: "sp-shop-foot" });
  const search = h("input", { class: "sp-shop-search-in", placeholder: "搜索商品", "aria-label": "搜索商品", enterkeyhint: "search" });
  const doSearch = (q) => {
    q = q.trim();
    if (!q) return;
    void app.addSearchHistory(q);
    search.value = "";
    open(listView2("search", q));
  };
  search.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) doSearch(search.value);
  });
  const master = h(
    "div",
    { class: "sp-master sp-shop-master" },
    h("header", { class: "sp-nav sp-nav-plain" }, h("button", { class: "sp-nav-btn", "aria-label": "返回主屏幕", onclick: () => pane.pop() }, icon("back")), title, right),
    body,
    foot,
    tabs
  );
  const side = wide ? split(phone, pane, () => h("div", { class: "sp-empty sp-shop-side-empty" }, icon("bag", 40), h("div", null, "点左边的商品或订单，详情会在这里打开"))) : null;
  const el2 = h("div", { class: `sp-app-screen sp-shop${wide ? " sp-two-col" : ""}` }, master, side?.el ?? null);
  const open = (f) => side ? side.open(f, { replace: true }) : void pane.push(f);
  const render = () => {
    const c = ctxOf2(phone);
    const keep = body.scrollTop;
    right.replaceChildren();
    foot.replaceChildren();
    foot.classList.add("sp-hidden");
    const cartN = c?.s.shop?.cart.length ?? 0;
    tabs.replaceChildren(
      ...TABS2.map(
        (t) => h(
          "button",
          { class: `sp-tab${t.id === tab ? " sp-on" : ""}`, dataset: { tab: t.id }, onclick: () => (tab = t.id, body.scrollTop = 0, render()) },
          icon(t.glyph, 22),
          h("span", null, t.name),
          t.id === "cart" && cartN ? h("i", { class: "sp-badge" }, String(cartN)) : null
        )
      )
    );
    title.textContent = tab === "home" ? "商店" : TABS2.find((t) => t.id === tab).name;
    if (!c) return body.replaceChildren(h("div", { class: "sp-empty" }, "先在酒馆里打开一个聊天"));
    const st = c.st;
    if (tab === "home") {
      right.append(h("button", { class: "sp-nav-btn", "aria-label": "换一批", title: "换一批推荐（调用一次模型）", onclick: () => void app.shopGenerate("home") }, icon("refresh")));
      const cats = [.../* @__PURE__ */ new Set([...[...st.items.values()].map((i) => i.category).filter(Boolean), ...DEFAULT_CATS])].slice(0, 14);
      const hist = c.s.shop?.history ?? [];
      const home = [...st.items.values()].filter((i) => !i.for && !i.query).sort((x, y) => y.seq - x.seq);
      const busy = app.shopBusy.has(app.shopBusyKey("home"));
      body.replaceChildren(
        ...nn(
          h("div", { class: "sp-shop-search" }, icon("search", 16), search, h("button", { class: "sp-shop-search-btn", onclick: () => doSearch(search.value) }, "搜索")),
          hist.length ? h("div", { class: "sp-shop-hist" }, hist.map((q) => h("button", { class: "sp-chip", onclick: () => doSearch(q) }, q)), h("button", { class: "sp-shop-hist-clear", "aria-label": "清空搜索记录", onclick: () => void app.clearSearchHistory() }, icon("trash", 14))) : null,
          h(
            "button",
            { class: "sp-shop-gift", onclick: () => giftPicker(c) },
            h("span", { class: "sp-shop-gift-ic" }, icon("gift", 22)),
            h("span", null, h("b", null, "给 TA 挑礼物"), h("small", null, "按对方的性格和你们的关系推荐，可以匿名送、写附言")),
            icon("chevron", 16)
          ),
          h("div", { class: "sp-shop-cats" }, cats.map((k) => h("button", { class: "sp-chip", onclick: () => open(listView2("category", k)) }, k))),
          h("div", { class: "sp-section-title" }, "猜你喜欢"),
          busy ? busyRow2("正在挑选…") : null,
          grid(c, home, busy ? "" : "还没有推荐，点右上角换一批")
        )
      );
      if (!autoTried && !home.length && !busy) {
        autoTried = true;
        void app.shopGenerate("home");
      }
    } else if (tab === "cart") {
      const cart = c.s.shop?.cart ?? [];
      const lines = cart.map((l) => ({ l, it: st.items.get(l.item) }));
      const picked = lines.filter((x) => x.l.picked && x.it);
      const sum = picked.reduce((n, x) => n + x.it.price * x.l.qty, 0);
      body.replaceChildren(
        lines.length ? h(
          "ul",
          { class: "sp-shop-cart" },
          lines.map(
            ({ l, it }) => h(
              "li",
              { class: `sp-shop-cline${it ? "" : " sp-off"}` },
              h("input", { type: "checkbox", class: "sp-check", checked: l.picked && !!it, disabled: !it, onchange: (e) => void app.cartUpdate(l.id, { picked: e.target.checked }) }),
              h("button", { class: "sp-shop-cpic", onclick: () => it && open(itemView(it.id)) }, pic(it ?? { name: "已下架" }, "sm")),
              h(
                "div",
                { class: "sp-shop-cmain" },
                h("div", { class: "sp-shop-cname" }, it?.name ?? "商品已失效（剧情回退了）"),
                l.option ? h("div", { class: "sp-row-sub" }, l.option) : null,
                h(
                  "div",
                  { class: "sp-shop-crow" },
                  it ? h("b", { class: "sp-shop-price" }, c.money(it.price)) : h("span"),
                  stepper(l.qty, (q) => void app.cartUpdate(l.id, { qty: q }))
                )
              ),
              h("button", { class: "sp-shop-cdel", "aria-label": "删除", onclick: () => void app.cartUpdate(l.id, { remove: true }) }, icon("close", 14))
            )
          )
        ) : h("div", { class: "sp-empty" }, "购物车是空的，去首页逛逛吧")
      );
      if (lines.length) {
        foot.classList.remove("sp-hidden");
        foot.append(
          h("span", { class: "sp-shop-sum" }, "合计 ", h("b", { class: "sp-shop-price" }, c.money(sum))),
          h(
            "button",
            {
              class: "sp-shop-buy",
              disabled: !picked.length,
              onclick: () => open(checkoutView(picked.map((x) => ({ item: x.l.item, qty: x.l.qty, ...x.l.option ? { option: x.l.option } : {}, cart: x.l.id }))))
            },
            `结算（${picked.length}）`
          )
        );
      }
    } else {
      const segs = [["all", "全部"], ["going", "待收货"], ["done", "已签收"], ["refund", "退款"], ["got", `收到的礼物${st.received.filter((g) => g.stage !== "delivered").length ? " ·" : ""}`]];
      const list = st.orders.filter(
        (o) => orderTab === "all" ? true : orderTab === "refund" ? !!o.refunded : orderTab === "done" ? o.stage === "delivered" && !o.refunded : o.stage !== "delivered" && !o.refunded
      );
      body.replaceChildren(
        h("div", { class: "sp-sq-seg" }, segs.map(([k, l]) => h("button", { class: orderTab === k ? "sp-on" : "", onclick: () => (orderTab = k, render()) }, l))),
        orderTab === "got" ? st.received.length ? h("div", { class: "sp-shop-orders" }, st.received.map((g) => giftCard(c, g, () => open(giftView(g.id))))) : h("div", { class: "sp-empty" }, "还没有人给你买过东西") : list.length ? h("div", { class: "sp-shop-orders" }, list.map((o) => orderCard(c, o, () => open(orderView(o.id))))) : h("div", { class: "sp-empty" }, "还没有订单")
      );
    }
    body.scrollTop = keep;
  };
  render();
  return {
    el: el2,
    update: () => {
      render();
      side?.update();
    },
    destroy: () => side?.destroy(),
    get detailFactory() {
      return side?.top()?.factory;
    },
    ...side ? { showDetail: (f) => side.open(f) } : {}
  };
}
function stepper(qty, set) {
  return h(
    "span",
    { class: "sp-shop-step" },
    h("button", { "aria-label": "减少", disabled: qty <= 1, onclick: (e) => (e.stopPropagation(), set(qty - 1)) }, "−"),
    h("span", null, String(qty)),
    h("button", { "aria-label": "增加", onclick: (e) => (e.stopPropagation(), set(qty + 1)) }, "+")
  );
}
function orderCard(c, o, onOpen) {
  const to = o.to === "user" ? "" : `送给 ${c.s.contacts[o.to]?.remark || c.s.people[o.to]?.name || "对方"}${o.anonymous ? "（匿名）" : ""}`;
  return h(
    "button",
    { class: "sp-shop-ocard", onclick: onOpen },
    h("div", { class: "sp-shop-ohead" }, h("span", null, o.lines[0]?.shop || "商店"), h("b", { class: `sp-shop-ostatus sp-st-${o.refunded ? "refund" : o.stage}` }, orderStatus(o))),
    h("div", { class: "sp-shop-orow" }, pic({ id: o.lines[0]?.item, name: o.lines[0]?.name ?? "", image: o.lines[0]?.image ?? "" }, "sm"), h("div", { class: "sp-shop-cmain" }, h("div", { class: "sp-shop-cname" }, orderLabel(o)), to ? h("div", { class: "sp-shop-to" }, icon("gift", 13), to) : null), h("b", null, c.money(o.total)))
  );
}
function listView2(kind, key) {
  return (phone) => {
    const app = phone.app;
    let tried = false;
    const mode = kind === "gift" ? "gift" : kind;
    const opts = kind === "search" ? { query: key } : kind === "category" ? { category: key } : { person: key };
    const body = h("div", { class: "sp-app-body sp-shop-body" });
    const titleText = () => kind === "search" ? `搜索「${key}」` : kind === "category" ? key : `送给 ${app.state?.contacts[key]?.remark || app.state?.people[key]?.name || "TA"} 的礼物`;
    const el2 = h("div", { class: "sp-app-screen sp-shop" }, nav(phone, titleText(), h("button", { class: "sp-nav-btn", "aria-label": "再找一些", title: "再找一些（调用一次模型）", onclick: () => void app.shopGenerate(mode, opts) }, icon("refresh"))), body);
    const render = () => {
      const c = ctxOf2(phone);
      if (!c) return;
      const all = [...c.st.items.values()];
      const k = key.toLowerCase();
      const items = kind === "gift" ? all.filter((i) => i.for === key) : kind === "category" ? all.filter((i) => i.category === key) : all.filter((i) => i.query === key || i.name.toLowerCase().includes(k) || i.tags.some((t) => t.toLowerCase().includes(k)) || i.category === key);
      items.sort((x, y) => y.seq - x.seq);
      const busy = app.shopBusy.has(app.shopBusyKey(mode, key));
      const p = kind === "gift" ? c.s.people[key] : void 0;
      body.replaceChildren(
        ...nn(
          p ? h("div", { class: "sp-shop-forhead" }, pav(c.s, p.id, 40), h("div", null, h("b", null, c.s.contacts[p.id]?.remark || p.name), h("div", { class: "sp-row-sub" }, p.summary))) : null,
          busy ? busyRow2(kind === "gift" ? "正在按 TA 的喜好挑…" : "正在找…") : null,
          grid(c, items, busy ? "" : "没找到，点右上角再找一些")
        )
      );
      if (!tried && items.length < 3 && !busy) {
        tried = true;
        void app.shopGenerate(mode, opts);
      }
    };
    render();
    return { el: el2, update: render };
  };
}
function itemView(id) {
  return (phone) => {
    const app = phone.app;
    const picks = /* @__PURE__ */ new Map();
    let qty = 1;
    const body = h("div", { class: "sp-app-body sp-shop-item" });
    const bar = h("div", { class: "sp-shop-bar" });
    const el2 = h("div", { class: "sp-app-screen sp-shop" }, nav(phone, "商品详情"), body, bar);
    const render = () => {
      const c = ctxOf2(phone);
      if (!c) return;
      const it = c.st.items.get(id);
      if (!it) return body.replaceChildren(h("div", { class: "sp-empty" }, "商品已失效（剧情回退了）"));
      for (const o of it.options) if (!picks.has(o.name)) picks.set(o.name, o.values[0]);
      const option = () => it.options.map((o) => `${o.name}：${picks.get(o.name)}`).join("，");
      const forP = it.for ? c.s.people[it.for] : void 0;
      body.replaceChildren(
        ...nn(
          pic(it, "lg"),
          phone.settings.webImages ? h(
            "div",
            { class: "sp-shop-credit" },
            h("span", null, c.s.shop?.images?.[it.id] ? `图片：${c.s.shop.images[it.id].credit}` : "正在找配图…"),
            h(
              "button",
              {
                class: "sp-btn-small",
                onclick: async () => {
                  const n = (c.s.shop?.images?.[it.id]?.n ?? 0) + 1;
                  const r = await fetchToLibrary(it.imgq || it.name, n, it.name);
                  if (!r) return phone.toast("没找到别的图");
                  await app.setShopImage(it.id, { asset: r.asset, credit: r.credit, n });
                }
              },
              "换一张"
            ),
            h(
              "button",
              {
                class: "sp-btn-small",
                onclick: async () => {
                  const id2 = await chooseImage(phone, "shop", "商品图", c.s.shop?.images?.[it.id]?.asset ?? null);
                  if (id2 === null) return;
                  await app.setShopImage(it.id, id2 ? { asset: id2, credit: "自己上传", n: 0 } : null);
                }
              },
              "用自己的"
            )
          ) : null,
          h(
            "div",
            { class: "sp-shop-pricebox" },
            h("b", { class: "sp-shop-price sp-big" }, c.money(it.price)),
            it.orig ? h("s", null, c.money(it.orig)) : null,
            h("span", { class: "sp-shop-sold" }, soldLabel(it.sold))
          ),
          h("h2", { class: "sp-shop-title" }, it.name),
          it.tags.length ? h("div", { class: "sp-shop-tags" }, it.tags.map((t) => h("span", null, t))) : null,
          it.desc ? h("p", { class: "sp-shop-desc" }, it.desc) : null,
          it.reason ? h("div", { class: "sp-shop-reasonbox" }, icon("gift", 15), h("span", null, forP ? `适合 ${c.s.contacts[forP.id]?.remark || forP.name}：` : "", it.reason)) : null,
          it.options.length ? h(
            "div",
            { class: "sp-shop-opts" },
            it.options.map(
              (o) => h("div", { class: "sp-shop-opt" }, h("span", { class: "sp-shop-opt-name" }, o.name), h("div", { class: "sp-shop-opt-vals" }, o.values.map((v) => h("button", { class: `sp-chip${picks.get(o.name) === v ? " sp-on" : ""}`, onclick: () => (picks.set(o.name, v), render()) }, v))))
            )
          ) : null,
          h("div", { class: "sp-shop-opt" }, h("span", { class: "sp-shop-opt-name" }, "数量"), stepper(qty, (q) => (qty = Math.max(1, Math.min(99, q)), render()))),
          h("div", { class: "sp-shop-meta" }, h("span", null, icon("truck", 15), it.days < 0.5 ? `同城配送，约 ${Math.max(1, Math.round(it.days * 24))} 小时送达` : `预计 ${Math.ceil(it.days)} 天送达`), h("span", null, icon("bag", 15), it.shop || "店铺")),
          h("div", { class: "sp-section-title" }, `评价 · ${it.rating.toFixed(1)} ${stars(it.rating)}`),
          it.reviews.length ? h(
            "ul",
            { class: "sp-shop-reviews" },
            it.reviews.map((r) => h("li", null, h("div", { class: "sp-shop-rhead" }, h("b", null, r.name), h("span", { class: "sp-shop-stars" }, stars(r.stars))), h("p", null, r.text)))
          ) : h("div", { class: "sp-cal-none" }, "还没有评价")
        )
      );
      bar.replaceChildren(
        h("button", { class: "sp-shop-barbtn", "aria-label": "分享", onclick: () => openShare(phone, { source: "shop", title: it.name, desc: `${c.money(it.price)} · ${it.shop}
${it.desc}` }) }, icon("share", 18), h("span", null, "分享")),
        h("button", { class: "sp-shop-barbtn", "aria-label": "收藏", onclick: () => void app.addFav({ kind: "shop", title: it.name, desc: `${c.money(it.price)} · ${it.shop}${it.desc ? `
${it.desc}` : ""}`, ref: it.id }).then((r) => phone.toast(r.ok ? "已收藏" : r.reason)) }, icon("star", 18), h("span", null, "收藏")),
        h("button", { class: "sp-shop-barbtn", "aria-label": "送人", onclick: () => go(c, checkoutView([{ item: it.id, qty, ...option() ? { option: option() } : {} }], it.for ?? "pick")) }, icon("gift", 18), h("span", null, "送人")),
        h(
          "button",
          {
            class: "sp-shop-add",
            onclick: async () => {
              const r = await app.cartAdd(it.id, qty, option() || void 0);
              phone.toast(r.ok ? "已加入购物车" : r.reason);
            }
          },
          "加入购物车"
        ),
        h("button", { class: "sp-shop-buy", onclick: () => go(c, checkoutView([{ item: it.id, qty, ...option() ? { option: option() } : {} }])) }, "立即购买")
      );
    };
    render();
    return { el: el2, update: render };
  };
}
function checkoutView(lines, presetTo) {
  return (phone) => {
    const app = phone.app;
    const back = phone.backFn(phone.creating);
    let to = presetTo && presetTo !== "pick" ? presetTo : "user";
    let ship = "standard";
    let anonymous = false;
    const note = h("input", { class: "sp-field", placeholder: "写给 TA 的话（可选，会附在卡片上）" });
    const address = h("input", { class: "sp-field", placeholder: "例如：青川一中 高二（3）班 / 学生宿舍 5 号楼", value: app.state?.shop?.address ?? "" });
    const body = h("div", { class: "sp-app-body sp-form sp-shop-checkout" });
    const bar = h("div", { class: "sp-shop-bar" });
    const el2 = h("div", { class: "sp-app-screen sp-shop" }, nav(phone, "确认订单"), body, bar);
    let paying = false;
    const pay = async () => {
      if (paying) return;
      const c = ctxOf2(phone);
      if (!c.w.initialized) {
        phone.toast("先设置钱包余额");
        return go(c, walletView);
      }
      if (to === "user" && address.value.trim()) void app.setShopAddress(address.value);
      paying = true;
      const r = await app.shopOrder(
        { lines: lines.map((l) => ({ item: l.item, qty: l.qty, ...l.option ? { option: l.option } : {} })), ship, to, note: to === "user" ? "" : note.value, anonymous: to !== "user" && anonymous, address: to === "user" ? address.value : "" },
        lines.map((l) => l.cart).filter((x) => !!x)
      );
      paying = false;
      if (!r.ok) return phone.toast(r.reason);
      phone.toast(to === "user" ? "支付成功，等待发货" : "支付成功，礼物会按剧情时间送到对方手里");
      back();
    };
    const render = () => {
      const c = ctxOf2(phone);
      if (!c) return;
      const rows = lines.map((l) => ({ l, it: c.st.items.get(l.item) })).filter((x) => x.it);
      const goods = rows.reduce((n, x) => n + x.it.price * x.l.qty, 0);
      const fee = ship === "express" ? EXPRESS_FEE : 0;
      const total = goods + fee;
      const days = Math.max(0, ...rows.map((x) => x.it.days));
      const contacts = Object.values(c.s.people).filter((p) => c.s.contacts[p.id] && !p.status);
      body.replaceChildren(
        ...nn(
          h("div", { class: "sp-section-title" }, "收件人"),
          h(
            "div",
            { class: "sp-shop-tos" },
            h("button", { class: `sp-chip${to === "user" ? " sp-on" : ""}`, onclick: () => (to = "user", render()) }, "自己"),
            contacts.map((p) => h("button", { class: `sp-chip sp-shop-to-chip${to === p.id ? " sp-on" : ""}`, onclick: () => (to = p.id, render()) }, pav(c.s, p.id, 18), c.s.contacts[p.id]?.remark || p.name))
          ),
          to === "user" ? h("label", { class: "sp-label" }, "收货地址（只用来显示，会记住）", address) : h(
            "div",
            { class: "sp-set-group" },
            h("div", { class: "sp-set-row sp-set-block" }, note),
            h("div", { class: "sp-set-row" }, h("span", { class: "sp-set-label" }, "匿名送出", h("small", null, "对方不知道是谁送的（可能会猜）")), switchEl(anonymous, (v) => anonymous = v))
          ),
          h("div", { class: "sp-section-title" }, "商品"),
          h(
            "ul",
            { class: "sp-shop-cart" },
            rows.map(({ l, it }) => h("li", { class: "sp-shop-cline" }, pic(it, "sm"), h("div", { class: "sp-shop-cmain" }, h("div", { class: "sp-shop-cname" }, it.name), l.option ? h("div", { class: "sp-row-sub" }, l.option) : null), h("span", { class: "sp-shop-cqty" }, `${c.money(it.price)} ×${l.qty}`)))
          ),
          h("div", { class: "sp-section-title" }, "配送"),
          h(
            "div",
            { class: "sp-set-group" },
            h("label", { class: "sp-set-row sp-shop-ship" }, h("input", { type: "radio", name: "ship", checked: ship === "standard", onchange: () => (ship = "standard", render()) }), h("span", { class: "sp-set-label" }, "标准配送", h("small", null, days < 0.5 ? "约几小时" : `约 ${Math.ceil(days)} 天`)), h("span", null, "免运费")),
            h("label", { class: "sp-set-row sp-shop-ship" }, h("input", { type: "radio", name: "ship", checked: ship === "express", onchange: () => (ship = "express", render()) }), h("span", { class: "sp-set-label" }, "加急", h("small", null, "时间减半")), h("span", null, `+${c.money(EXPRESS_FEE)}`))
          ),
          h(
            "div",
            { class: "sp-shop-sumbox" },
            h("div", null, h("span", null, "商品"), h("span", null, c.money(goods))),
            h("div", null, h("span", null, "运费"), h("span", null, fee ? c.money(fee) : "免运费")),
            h("div", null, h("span", null, "钱包可用"), h("span", { class: total > c.w.available ? "sp-danger" : "" }, c.w.initialized ? c.money(c.w.available) : "未设置"))
          ),
          h("p", { class: "sp-hint" }, "物流按剧情时间推进：剧情里时间往前走，快递才会到。送达前可以取消订单，钱会退回钱包。")
        )
      );
      bar.replaceChildren(h("span", { class: "sp-shop-sum" }, "实付 ", h("b", { class: "sp-shop-price" }, c.money(total))), h("button", { class: "sp-shop-buy", onclick: () => void pay() }, c.w.initialized ? "支付" : "去设置钱包"));
    };
    render();
    return { el: el2, update: render };
  };
}
function orderView(orderId) {
  return (phone) => {
    const app = phone.app;
    const body = h("div", { class: "sp-app-body sp-form sp-shop-order" });
    const el2 = h("div", { class: "sp-app-screen sp-shop" }, nav(phone, "订单详情"), body);
    const render = () => {
      const c = ctxOf2(phone);
      if (!c) return;
      const o = c.st.orders.find((x) => x.id === orderId);
      if (!o) return body.replaceChildren(h("div", { class: "sp-empty" }, "订单已失效（剧情回退了）"));
      const now2 = c.st.now;
      const idx = o.steps.findIndex((s) => s.stage === o.stage);
      const eta = o.at + o.span - now2;
      const toName = o.to === "user" ? "" : c.s.contacts[o.to]?.remark || c.s.people[o.to]?.name || "对方";
      const head = o.refunded ? "钱已退回钱包" : o.stage === "delivered" ? o.to === "user" ? "已签收" : `${toName} 已经收到了` : eta < 60 ? "马上就到" : eta < 1440 ? `预计 ${Math.ceil(eta / 60)} 小时后送达` : `预计 ${Math.ceil(eta / 1440)} 天后送达`;
      const canRefund = !o.refunded && !(o.to !== "user" && o.stage === "delivered");
      body.replaceChildren(
        ...nn(
          h("div", { class: `sp-shop-ohero sp-st-${o.refunded ? "refund" : o.stage}` }, h("b", null, orderStatus(o)), h("span", null, head)),
          h(
            "ol",
            { class: "sp-shop-track" },
            [...o.steps].reverse().map((s, i, all) => {
              const reached = all.length - 1 - i <= idx && !(o.refunded && s.at > o.refunded.at);
              return h("li", { class: reached ? "sp-on" : "" }, h("i"), h("div", null, h("b", null, STAGE_LABEL[s.stage]), h("span", null, reached ? chatTimeLabel(s.at, now2) : "")));
            }),
            o.refunded ? h("li", { class: "sp-on sp-refund" }, h("i"), h("div", null, h("b", null, `已退款 ${c.money(o.refunded.amount)}`), h("span", null, `${chatTimeLabel(o.refunded.at, now2)} · ${o.refunded.reason}`))) : null
          ),
          o.to === "user" ? o.address ? h("div", { class: "sp-shop-addr" }, icon("location", 15), o.address) : null : h("div", { class: "sp-shop-addr" }, icon("gift", 15), `送给 ${toName}${o.anonymous ? "（匿名）" : ""}${o.note ? `：“${o.note}”` : ""}`),
          h(
            "ul",
            { class: "sp-shop-cart" },
            o.lines.map((l) => {
              const rv = o.reviews.find((r) => r.item === l.item);
              return h(
                "li",
                { class: "sp-shop-cline" },
                pic({ id: l.item, name: l.name, image: l.image ?? "" }, "sm"),
                h("div", { class: "sp-shop-cmain" }, h("div", { class: "sp-shop-cname" }, l.name), l.option ? h("div", { class: "sp-row-sub" }, l.option) : null, rv ? h("div", { class: "sp-row-sub" }, `我的评价：${stars(rv.stars)} ${rv.text}`) : null),
                h("div", { class: "sp-shop-cqty" }, `${c.money(l.price)} ×${l.qty}`, o.to === "user" && o.stage === "delivered" && !o.refunded && !rv ? h("button", { class: "sp-btn-small", onclick: () => void review(phone, o.id, l.item, l.name) }, "评价") : null)
              );
            })
          ),
          h("div", { class: "sp-shop-sumbox" }, o.fee ? h("div", null, h("span", null, "加急运费"), h("span", null, c.money(o.fee))) : null, h("div", null, h("b", null, "实付"), h("b", null, c.money(o.total)))),
          h(
            "div",
            { class: "sp-shop-oacts" },
            h(
              "button",
              {
                class: "sp-btn-small",
                onclick: async () => {
                  for (const l of o.lines) if (c.st.items.has(l.item)) await app.cartAdd(l.item, l.qty, l.option);
                  phone.toast("已加入购物车");
                }
              },
              "再买一次"
            ),
            canRefund ? h(
              "button",
              {
                class: "sp-btn-small sp-danger",
                onclick: async () => {
                  const v = await sheet(phone, o.stage === "delivered" ? "退货退款" : "取消订单", [{ label: "原因", placeholder: "例如：不想要了 / 买错了 / 质量问题" }], "确定");
                  if (!v) return;
                  const r = await app.shopRefund(o.id, v[0] ?? "");
                  phone.toast(r.ok ? "已退款到钱包" : r.reason);
                }
              },
              o.stage === "delivered" ? "退货退款" : o.stage === "paid" ? "取消订单" : "申请退款"
            ) : null
          )
        )
      );
    };
    render();
    return { el: el2, update: render };
  };
}
async function review(phone, orderId, item, name) {
  const v = await sheet(phone, `评价「${name.slice(0, 16)}」`, [{ label: "星级（1~5）", value: "5" }, { label: "评价内容", multiline: true, placeholder: "说说用起来怎么样" }], "发布");
  if (!v) return;
  const r = await phone.app.shopReview(orderId, item, Number(v[0]) || 5, v[1] ?? "");
  phone.toast(r.ok ? "评价已发布" : r.reason);
}
function giftFrom(c, g) {
  return g.anonymous ? "匿名" : c.s.contacts[g.from]?.remark || c.s.people[g.from]?.name || "对方";
}
function giftCard(c, g, onOpen) {
  return h(
    "button",
    { class: "sp-shop-ocard sp-shop-got", onclick: onOpen },
    h("div", { class: "sp-shop-ohead" }, h("span", { class: "sp-shop-to" }, icon("gift", 13), `${giftFrom(c, g)} 送你的`), h("b", { class: `sp-shop-ostatus sp-st-${g.stage}` }, STAGE_LABEL[g.stage])),
    h("div", { class: "sp-shop-orow" }, pic({ name: g.name, image: g.image }, "sm"), h("div", { class: "sp-shop-cmain" }, h("div", { class: "sp-shop-cname" }, g.name), g.note ? h("div", { class: "sp-row-sub" }, `“${g.note}”`) : null))
  );
}
function giftView(giftId) {
  return (phone) => {
    const body = h("div", { class: "sp-app-body sp-form sp-shop-order" });
    const el2 = h("div", { class: "sp-app-screen sp-shop" }, nav(phone, "收到的礼物"), body);
    const render = () => {
      const c = ctxOf2(phone);
      if (!c) return;
      const g = c.st.received.find((x) => x.id === giftId);
      if (!g) return body.replaceChildren(h("div", { class: "sp-empty" }, "已失效（剧情回退了）"));
      const now2 = c.st.now;
      const idx = g.steps.findIndex((s) => s.stage === g.stage);
      const eta = g.at + g.span - now2;
      body.replaceChildren(
        ...nn(
          h("div", { class: `sp-shop-ohero sp-shop-gifthero sp-st-${g.stage}` }, h("b", null, g.stage === "delivered" ? "礼物到了" : STAGE_LABEL[g.stage]), h("span", null, g.stage === "delivered" ? `${giftFrom(c, g)} 送你的` : eta < 60 ? "马上就到" : eta < 1440 ? `预计 ${Math.ceil(eta / 60)} 小时后送达` : `预计 ${Math.ceil(eta / 1440)} 天后送达`)),
          pic({ name: g.name, image: g.image }, "lg"),
          h("h2", { class: "sp-shop-title" }, g.name),
          g.desc ? h("p", { class: "sp-shop-desc" }, g.desc) : null,
          g.note ? h("div", { class: "sp-shop-reasonbox" }, icon("gift", 15), h("span", null, `附言：${g.note}`)) : null,
          h(
            "ol",
            { class: "sp-shop-track" },
            [...g.steps].reverse().map((s, i, all) => {
              const reached = all.length - 1 - i <= idx;
              return h("li", { class: reached ? "sp-on" : "" }, h("i"), h("div", null, h("b", null, STAGE_LABEL[s.stage]), h("span", null, reached ? chatTimeLabel(s.at, now2) : "")));
            })
          ),
          g.anonymous ? h("p", { class: "sp-hint" }, "对方匿名送的，你不知道是谁。") : h("button", { class: "sp-btn-primary", onclick: () => openConversation(phone, g.from) }, `给 ${giftFrom(c, g)} 发消息`),
          h("p", { class: "sp-hint" }, "这是对方花钱买的，不会出现在你的订单里，也不动你的钱包。")
        )
      );
    };
    render();
    return { el: el2, update: render };
  };
}

// src/ui/reader-app.ts
var THEMES = [
  { id: "white", label: "白", bg: "#ffffff", fg: "#222" },
  { id: "paper", label: "羊皮纸", bg: "#f5ecd7", fg: "#4a3b2a" },
  { id: "green", label: "豆沙绿", bg: "#cce8cf", fg: "#24332a" },
  { id: "gray", label: "浅灰", bg: "#e9e9ec", fg: "#2a2a2e" },
  { id: "night", label: "夜间", bg: "#16171b", fg: "#9a9aa2" }
];
var FONTS2 = {
  serif: '"Songti SC", "Noto Serif SC", "Source Han Serif SC", STSong, serif',
  sans: '-apple-system, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif',
  kai: '"Kaiti SC", STKaiti, KaiTi, "LXGW WenKai", serif'
};
function cover(b) {
  const c = avatarColor(b.title);
  return h(
    "div",
    { class: "sp-rd-cover", style: { background: `linear-gradient(160deg, color-mix(in srgb, ${c} 75%, #fff), ${c})` } },
    h("b", null, b.title),
    b.author ? h("small", null, b.author) : null
  );
}
function pct(b) {
  const n = b.chapters.length || 1;
  return `${Math.min(100, Math.round((b.progress.ch + b.progress.ratio) / n * 100))}%`;
}
function readerApp(phone) {
  const pane = phone.creating;
  const body = h("div", { class: "sp-app-body sp-rd-shelf" });
  let busy = "";
  const doImport = async () => {
    const files = await pickBookFiles();
    if (!files.length) return;
    for (const f of files) {
      busy = `正在导入《${f.name}》…`;
      void render();
      try {
        const m = await importBook(f);
        phone.toast(`已导入《${m.title}》，共 ${m.chapters.length} 章`);
      } catch (e) {
        phone.toast(`导入失败：${e.message}`, 3500);
      }
    }
    busy = "";
    void render();
  };
  const el2 = h("div", { class: "sp-app-screen sp-rd" }, nav(phone, "阅读", h("button", { class: "sp-nav-btn", "aria-label": "导入小说", title: "导入 txt / epub", onclick: () => void doImport() }, icon("plus"))), body);
  const render = async () => {
    const books = await listBooks().catch(() => []);
    body.replaceChildren(
      busy ? h("div", { class: "sp-sq-loading" }, h("span", { class: "sp-typing-dots" }, h("i"), h("i"), h("i")), busy) : "",
      books.length ? h(
        "div",
        { class: "sp-rd-grid" },
        books.map(
          (b) => h(
            "div",
            { class: "sp-rd-book" },
            h("button", { class: "sp-rd-open", onclick: () => pane.push(bookView(b.id)) }, cover(b)),
            h("div", { class: "sp-rd-name" }, b.title),
            h(
              "div",
              { class: "sp-rd-sub" },
              h("span", null, b.opened ? `读到 ${pct(b)}` : "未读"),
              h(
                "button",
                {
                  class: "sp-rd-del",
                  "aria-label": `删除《${b.title}》`,
                  onclick: async () => {
                    if (!confirm(`从书架删除《${b.title}》？划线和进度也会删除。`)) return;
                    await deleteBook(b.id);
                    void render();
                  }
                },
                icon("trash", 13)
              )
            )
          )
        ),
        h("button", { class: "sp-rd-book sp-rd-add", onclick: () => void doImport() }, h("div", { class: "sp-rd-cover" }, icon("plus", 28)), h("div", { class: "sp-rd-name" }, "导入"))
      ) : h(
        "div",
        { class: "sp-rd-empty" },
        icon("book", 42),
        h("p", null, "书架是空的"),
        h("p", { class: "sp-hint" }, "支持 txt（UTF-8 / GBK 都可以）和 epub。书只存在这台设备的浏览器里，所有聊天共用；不会整本发给模型，只有你分享的片段会让 TA 看到。"),
        h("button", { class: "sp-btn-primary", onclick: () => void doImport() }, "导入小说")
      )
    );
  };
  void render();
  return { el: el2, update: () => void render() };
}
function sharedNotes(phone, bookId, ch) {
  const a = phone.app.state;
  if (!a) return [];
  const chat = phone.app.chat();
  const msgs = a.events.filter((e) => (e.type === "dm.send" || e.type === "group.send") && isEventEffective(a, e, chat) && !a.deletedEvents.includes(e.id));
  const convOf = (e) => e.payload.group ? `g:${String(e.payload.group)}` : `d:${e.actor === "user" ? String(e.payload.to) : e.actor}`;
  const out = [];
  msgs.forEach((e, i) => {
    const sh = e.payload.share;
    if (e.actor !== "user" || e.payload.kind !== "share" || sh?.source !== "book" || !sh.ref?.startsWith(`${bookId}|${ch}|`)) return;
    const conv = convOf(e);
    const replies = [];
    for (const m of msgs.slice(i + 1)) {
      if (convOf(m) !== conv) continue;
      if (m.actor === "user") {
        if (replies.length) break;
        continue;
      }
      replies.push({ who: displayName(a, m.actor), text: String(m.payload.text ?? "") || "[表情 / 图片]" });
      if (replies.length >= 6) break;
    }
    out.push({ excerpt: sh.desc, to: e.payload.group ? "群聊" : displayName(a, String(e.payload.to)), replies });
  });
  return out;
}
function bookView(bookId) {
  return (phone) => {
    const pane = phone.creating;
    const back = phone.backFn(pane);
    const pref = phone.settings.reader;
    let meta;
    let chapters = [];
    let ch = 0;
    let chrome = false;
    let lastSig = "";
    const page = h("div", { class: "sp-rd-page" });
    const scroller = h("div", { class: "sp-rd-scroll" }, page);
    const warm = h("div", { class: "sp-rd-warm" });
    const titleEl = h("div", { class: "sp-rd-bar-title" });
    const progressEl = h("span", { class: "sp-rd-pct" });
    const topBar = h(
      "div",
      { class: "sp-rd-top" },
      h("button", { class: "sp-nav-btn", "aria-label": "返回书架", onclick: () => back() }, icon("back")),
      titleEl,
      h("button", { class: "sp-nav-btn", "aria-label": "书签", title: "在这里加书签", onclick: () => void addBookmark() }, icon("star"))
    );
    const bottomBar = h(
      "div",
      { class: "sp-rd-bottom" },
      h("button", { class: "sp-rd-tool", onclick: () => tocSheet() }, icon("note", 18), h("span", null, "目录")),
      h("button", { class: "sp-rd-tool", onclick: () => shareView() }, icon("share", 18), h("span", null, "分享这页")),
      h("button", { class: "sp-rd-tool", onclick: () => styleSheet() }, icon("palette", 18), h("span", null, "护眼")),
      progressEl
    );
    const pop = h("div", { class: "sp-rd-pop sp-hidden" });
    const el2 = h("div", { class: "sp-app-screen sp-rd-reader" }, scroller, warm, topBar, bottomBar, pop);
    const applyStyle = () => {
      const t = THEMES.find((x) => x.id === pref.theme) ?? THEMES[1];
      el2.style.setProperty("--rd-bg", t.bg);
      el2.style.setProperty("--rd-fg", t.fg);
      el2.style.setProperty("--rd-fs", `${pref.fontSize}px`);
      el2.style.setProperty("--rd-lh", String(pref.lineHeight));
      el2.style.setProperty("--rd-font", FONTS2[pref.font]);
      el2.dataset.theme = pref.theme;
      warm.style.opacity = String(pref.warm / 100);
    };
    const setChrome = (v) => {
      chrome = v;
      el2.classList.toggle("sp-rd-chrome", v);
    };
    let saveTimer;
    const ratio = () => {
      const max = scroller.scrollHeight - scroller.clientHeight;
      return max > 0 ? scroller.scrollTop / max : 0;
    };
    const saveProgress = () => {
      if (!meta) return;
      clearTimeout(saveTimer);
      progressEl.textContent = pct({ ...meta, progress: { ch, ratio: ratio() } });
      saveTimer = setTimeout(() => {
        if (!meta) return;
        meta.progress = { ch, ratio: ratio() };
        meta.opened = Date.now();
        void saveMeta(meta);
      }, 400);
    };
    scroller.addEventListener("scroll", saveProgress, { passive: true });
    const paint = (p, marks) => {
      for (const m of marks) {
        const key = m.text.trim();
        if (!key) continue;
        const first = key.split("\n")[0].trim();
        const idx = p.indexOf(first.length > 60 ? first.slice(0, 60) : first);
        if (idx >= 0 && first.length >= 2) {
          const len = Math.min(p.length - idx, first.length);
          return [p.slice(0, idx), h("mark", { class: m.cls, dataset: { i: String(m.i) } }, p.slice(idx, idx + len)), p.slice(idx + len)];
        }
        if (key.includes(p.trim()) && p.trim().length >= 4) return [h("mark", { class: m.cls, dataset: { i: String(m.i) } }, p)];
      }
      return [p];
    };
    const renderChapter = (keepRatio) => {
      const c = chapters[ch];
      if (!meta || !c) return;
      titleEl.textContent = meta.title;
      const notes = sharedNotes(phone, bookId, ch);
      lastSig = JSON.stringify(notes.map((n) => n.replies.length));
      const marks = [
        ...notes.map((n, i) => ({ text: n.excerpt, cls: "sp-rd-shared", i })),
        ...meta.marks.filter((m) => m.ch === ch).map((m, i) => ({ text: m.text, cls: "sp-rd-mark", i: 1e3 + i }))
      ];
      const paras = c.text.split(/\n+/).filter((x) => x.trim());
      page.replaceChildren(
        h("h2", { class: "sp-rd-chtitle" }, c.title),
        ...paras.map((p) => h("p", null, ...paint(p.trim(), marks))),
        h(
          "div",
          { class: "sp-rd-chnav" },
          h("button", { disabled: ch === 0, onclick: () => go2(ch - 1) }, "上一章"),
          h("span", null, `${ch + 1} / ${chapters.length}`),
          h("button", { disabled: ch >= chapters.length - 1, onclick: () => go2(ch + 1) }, "下一章")
        )
      );
      for (const m of page.querySelectorAll("mark.sp-rd-shared")) {
        const n = notes[Number(m.dataset.i)];
        if (!n) continue;
        m.append(h("sup", { class: "sp-rd-bubble" }, icon("comment", 11), n.replies.length ? String(n.replies.length) : ""));
        m.addEventListener("click", (e) => {
          e.stopPropagation();
          showNote(m, n);
        });
      }
      requestAnimationFrame(() => {
        const max = scroller.scrollHeight - scroller.clientHeight;
        scroller.scrollTop = keepRatio !== void 0 ? keepRatio * max : 0;
        saveProgress();
      });
    };
    const go2 = (n) => {
      ch = Math.max(0, Math.min(chapters.length - 1, n));
      renderChapter(0);
    };
    const showNote = (anchor, n) => {
      pop.replaceChildren(
        h("div", { class: "sp-rd-pop-title" }, `分享给 ${n.to}`),
        n.replies.length ? h("ul", null, n.replies.map((r2) => h("li", null, h("b", null, r2.who), r2.text))) : h("div", { class: "sp-hint" }, "对方还没有回应"),
        h("button", { class: "sp-btn-small", onclick: () => pop.classList.add("sp-hidden") }, "关闭")
      );
      pop.classList.remove("sp-hidden");
      const r = anchor.getBoundingClientRect();
      const host = el2.getBoundingClientRect();
      pop.style.top = `${Math.min(host.height - 220, r.bottom - host.top + 6)}px`;
    };
    const selected = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || !sel.rangeCount) return "";
      const r = sel.getRangeAt(0);
      if (!page.contains(r.commonAncestorContainer)) return "";
      return sel.toString().trim();
    };
    const share = (text) => {
      if (!meta) return;
      const c = chapters[ch];
      const sh = { source: "book", title: `《${meta.title}》${c.title}`, desc: text.slice(0, 1500), ...meta.author ? { author: meta.author } : {}, ref: `${bookId}|${ch}|${Date.now().toString(36)}` };
      openShare(phone, sh);
    };
    const selBar = h("div", { class: "sp-rd-selbar sp-hidden" });
    el2.append(selBar);
    const onSelect = () => {
      const t = selected();
      if (!t) return selBar.classList.add("sp-hidden");
      const r = window.getSelection().getRangeAt(0).getBoundingClientRect();
      const host = el2.getBoundingClientRect();
      selBar.style.top = `${Math.max(60, r.top - host.top - 46)}px`;
      selBar.replaceChildren(
        h("button", { onmousedown: (e) => e.preventDefault(), onclick: () => (selBar.classList.add("sp-hidden"), share(t)) }, icon("share", 15), "分享给 TA"),
        h(
          "button",
          {
            onmousedown: (e) => e.preventDefault(),
            onclick: async () => {
              selBar.classList.add("sp-hidden");
              if (!meta) return;
              meta.marks.push({ id: `mk${Date.now().toString(36)}`, ch, text: t.slice(0, 500), at: Date.now() });
              await saveMeta(meta);
              window.getSelection()?.removeAllRanges();
              renderChapter(ratio());
            }
          },
          icon("edit", 15),
          "划线"
        ),
        h("button", { onmousedown: (e) => e.preventDefault(), onclick: () => (selBar.classList.add("sp-hidden"), void phone.app.addFav({ kind: "book", title: `《${meta?.title ?? ""}》${chapters[ch]?.title ?? ""}`, desc: t.slice(0, 600), ref: bookId }).then(() => phone.toast("已收藏"))) }, icon("star", 15), "收藏"),
        h("button", { onmousedown: (e) => e.preventDefault(), onclick: () => (selBar.classList.add("sp-hidden"), void navigator.clipboard?.writeText(t).then(() => phone.toast("已复制"))) }, icon("copy", 15), "复制")
      );
      selBar.classList.remove("sp-hidden");
    };
    page.addEventListener("mouseup", () => setTimeout(onSelect, 0));
    page.addEventListener("touchend", () => setTimeout(onSelect, 250));
    scroller.addEventListener("click", (e) => {
      if (selected() || e.target.closest("button, mark.sp-rd-shared")) return;
      pop.classList.add("sp-hidden");
      const r = scroller.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width;
      if (pref.tap && x < 0.28) return scroller.scrollBy({ top: -scroller.clientHeight * 0.9, behavior: "smooth" });
      if (pref.tap && x > 0.72) return scroller.scrollBy({ top: scroller.clientHeight * 0.9, behavior: "smooth" });
      setChrome(!chrome);
    });
    const sheetEl = (title, ...content) => {
      const mask = h("div", { class: "sp-sheet-mask", onclick: (e) => e.target === mask && mask.remove() }, h("div", { class: "sp-sheet sp-rd-sheet" }, h("div", { class: "sp-sheet-title" }, title), ...content.filter((x) => !!x)));
      el2.append(mask);
      return mask;
    };
    const tocSheet = () => {
      if (!meta) return;
      const m = meta;
      const list = h(
        "ol",
        { class: "sp-rd-toc" },
        m.chapters.map((t, i) => h("li", null, h("button", { class: i === ch ? "sp-on" : "", onclick: () => (mask.remove(), go2(i)) }, t)))
      );
      const marks = m.bookmarks.length ? h("div", null, h("div", { class: "sp-section-title" }, "书签"), h("ul", { class: "sp-rd-toc" }, m.bookmarks.map((b) => h("li", null, h("button", { onclick: () => (mask.remove(), ch = b.ch, renderChapter(b.ratio)) }, `${m.chapters[b.ch] ?? ""} · ${b.label}`))))) : null;
      const lines = m.marks.length ? h("div", null, h("div", { class: "sp-section-title" }, "划线"), h("ul", { class: "sp-rd-toc" }, m.marks.map((k) => h("li", null, h("button", { onclick: () => (mask.remove(), go2(k.ch)) }, `「${k.text.slice(0, 40)}」`))))) : null;
      const mask = sheetEl(`目录 · ${m.chapters.length} 章`, marks, lines, list);
      requestAnimationFrame(() => list.querySelector(".sp-on")?.scrollIntoView({ block: "center" }));
    };
    const styleSheet = () => {
      const save = () => (applyStyle(), saveSettings());
      const step = (label, get, dec, inc) => h("div", { class: "sp-rd-row" }, h("span", null, label), h("div", { class: "sp-shop-step" }, h("button", { onclick: () => (dec(), save(), redraw()) }, "−"), h("span", null, get()), h("button", { onclick: () => (inc(), save(), redraw()) }, "+")));
      const box = h("div", { class: "sp-rd-style" });
      const redraw = () => box.replaceChildren(
        h("div", { class: "sp-rd-themes" }, THEMES.map((t) => h("button", { class: `sp-rd-theme${pref.theme === t.id ? " sp-on" : ""}`, style: { background: t.bg, color: t.fg }, onclick: () => (pref.theme = t.id, save(), redraw()) }, t.label))),
        step("字号", () => String(pref.fontSize), () => pref.fontSize = Math.max(13, pref.fontSize - 1), () => pref.fontSize = Math.min(30, pref.fontSize + 1)),
        step("行距", () => pref.lineHeight.toFixed(1), () => pref.lineHeight = Math.max(1.3, +(pref.lineHeight - 0.1).toFixed(1)), () => pref.lineHeight = Math.min(2.8, +(pref.lineHeight + 0.1).toFixed(1))),
        h(
          "div",
          { class: "sp-rd-row" },
          h("span", null, "字体"),
          h("div", { class: "sp-rd-fonts" }, ["serif", "sans", "kai"].map((f) => h("button", { class: `sp-chip${pref.font === f ? " sp-on" : ""}`, onclick: () => (pref.font = f, save(), redraw()) }, f === "serif" ? "宋体" : f === "sans" ? "黑体" : "楷体")))
        ),
        h(
          "div",
          { class: "sp-rd-row" },
          h("span", null, "暖光护眼"),
          (() => {
            const r = h("input", { type: "range", min: 0, max: 60, step: 5, value: String(pref.warm) });
            r.addEventListener("input", () => (pref.warm = Number(r.value), save()));
            return r;
          })()
        ),
        h("div", { class: "sp-rd-row" }, h("span", null, "点两侧翻页"), switchEl(pref.tap, (v) => (pref.tap = v, save())))
      );
      redraw();
      sheetEl("阅读设置", box);
    };
    const addBookmark = async () => {
      if (!meta) return;
      const c = chapters[ch];
      const at = Math.floor(ratio() * c.text.length);
      meta.bookmarks.unshift({ ch, ratio: ratio(), label: c.text.slice(at, at + 16).replace(/\s+/g, " "), at: Date.now() });
      meta.bookmarks = meta.bookmarks.slice(0, 50);
      await saveMeta(meta);
      phone.toast("已加书签");
    };
    const shareView = () => {
      const host = scroller.getBoundingClientRect();
      const ps = [...page.querySelectorAll("p")].filter((p) => {
        const r = p.getBoundingClientRect();
        return r.bottom > host.top + 40 && r.top < host.bottom - 40;
      });
      let text = "";
      for (const p of ps) {
        if ((text + p.textContent).length > 1500) break;
        text += `${p.textContent}
`;
      }
      if (!text.trim()) return phone.toast("这一页没有正文");
      share(text.trim());
    };
    const load = async () => {
      meta = await getBook(bookId);
      chapters = await getChapters(bookId);
      if (!meta || !chapters.length) {
        page.replaceChildren(h("div", { class: "sp-empty" }, "这本书读不出来了，可能被删除了"));
        return;
      }
      ch = Math.min(meta.progress.ch, chapters.length - 1);
      meta.opened = Date.now();
      void saveMeta(meta);
      renderChapter(meta.progress.ratio);
    };
    applyStyle();
    void load();
    return {
      el: el2,
      dark: pref.theme === "night",
      // 聊天里有了新回应：重画本章的标注
      update: () => {
        if (!meta) return;
        const sig = JSON.stringify(sharedNotes(phone, bookId, ch).map((n) => n.replies.length));
        if (sig !== lastSig) renderChapter(ratio());
      },
      destroy: () => clearTimeout(saveTimer)
    };
  };
}

// src/ui/mail-app.ts
function partyAv(s, m, side, size) {
  const id = side === "from" ? m.from : m.to;
  if (id === "ext") {
    const a = avatar(m.ext?.name ?? "?", size);
    a.classList.add("sp-ml-extav");
    a.dataset.cat = m.cat;
    return a;
  }
  return pav(s, id, size);
}
var who2 = (s) => (id) => displayName(s, id);
function mailApp(phone) {
  const pane = phone.creating;
  const app = phone.app;
  const wide = pane.width >= WIDE;
  let box = "in";
  let filter = "all";
  const body = h("div", { class: "sp-app-body sp-ml" });
  const seg = h("div", { class: "sp-sq-seg sp-cal-seg" });
  const chips = h("div", { class: "sp-ml-chips" });
  const side = wide ? split(phone, pane, () => h("div", { class: "sp-empty" }, "选一封信")) : null;
  const open = (f) => side ? side.open(f, { replace: true }) : void pane.push(f);
  const fetchBtn = h("button", { class: "sp-nav-btn", "aria-label": "收取邮件", title: "收取邮件（学校、公司、平台等外部来信）", onclick: () => void app.fetchMail().then(render) }, icon("refresh"));
  const master = h(
    "div",
    { class: "sp-master" },
    nav(phone, "信件", fetchBtn, h("button", { class: "sp-nav-btn", "aria-label": "我的邮箱", title: "我的邮箱地址和签名", onclick: () => open(mailMeView) }, icon("me")), h("button", { class: "sp-nav-btn", "aria-label": "写信", title: "写信", onclick: () => open(composeView({})) }, icon("edit"))),
    seg,
    chips,
    body
  );
  const el2 = h("div", { class: `sp-app-screen${wide ? " sp-two-col" : ""}` }, master, side?.el ?? null);
  const render = () => {
    const s = app.state;
    fetchBtn.classList.toggle("sp-spin", app.mailBusy);
    if (!s) return body.replaceChildren(h("div", { class: "sp-empty" }, "先在酒馆里打开一个聊天"));
    const { mails, now: now2 } = app.mails();
    const read = new Set(s.mailRead ?? []);
    const inbox = mails.filter((m) => m.to === "user" && m.delivered);
    const unread = inbox.filter((m) => !read.has(m.id)).length;
    seg.replaceChildren(
      h("button", { class: box === "in" ? "sp-on" : "", onclick: () => (box = "in", render()) }, `收件箱${unread ? ` · ${unread}` : ""}`),
      h("button", { class: box === "out" ? "sp-on" : "", onclick: () => (box = "out", render()) }, "已寄出")
    );
    const cats = new Set(inbox.map((m) => m.from === "ext" ? m.cat : "people"));
    const filters = ["all", "people", "school", "work", "personal", "service", "other"];
    const label = (f) => f === "all" ? "全部" : f === "people" ? "联系人" : f === "personal" ? "其他个人" : MAIL_CATS[f];
    chips.replaceChildren(...box === "in" && cats.size > 1 ? filters.filter((f) => f === "all" || cats.has(f)).map((f) => h("button", { class: `sp-chip${filter === f ? " sp-on" : ""}`, onclick: () => (filter = f, render()) }, label(f))) : []);
    const inFilter = (m) => filter === "all" || (filter === "people" ? m.from !== "ext" : m.from === "ext" && m.cat === filter);
    const list = box === "in" ? inbox.filter(inFilter) : mails.filter((m) => m.from === "user");
    body.replaceChildren(
      list.length ? h(
        "ul",
        { class: "sp-ml-list" },
        list.map((m) => {
          const sideOf = box === "in" ? "from" : "to";
          return h(
            "li",
            null,
            h(
              "button",
              { class: `sp-ml-item${box === "in" && !read.has(m.id) ? " sp-ml-new" : ""}`, onclick: () => open(readView(m.id)) },
              partyAv(s, m, sideOf, 40),
              h(
                "div",
                { class: "sp-ml-main" },
                h(
                  "div",
                  { class: "sp-ml-top" },
                  h("b", null, mailPartyName(m, sideOf, who2(s), "我")),
                  m.from === "ext" || m.to === "ext" ? h("span", { class: "sp-ml-tag", dataset: { cat: m.cat } }, MAIL_CATS[m.cat]) : null,
                  m.lang ? h("span", { class: "sp-ml-tag" }, m.lang.toUpperCase()) : null,
                  h("time", null, box === "out" && !m.delivered ? `在路上 · 约 ${Math.max(1, Math.ceil((m.arrive - now2) / 60))} 小时` : chatTimeLabel(m.delivered ? m.arrive : m.at, now2))
                ),
                h("div", { class: "sp-ml-subject" }, icon(m.style === "email" ? "mail" : "note", 13), m.subject || (m.style === "email" ? "（无主题）" : "一封信")),
                h("div", { class: "sp-ml-preview" }, (m.translation ?? m.body).replace(/\s+/g, " ").slice(0, 60))
              )
            )
          );
        })
      ) : h(
        "div",
        { class: "sp-empty" },
        box === "in" ? filter !== "all" ? "这个分类里没有信" : "还没有收到信。人物有长话要说时会写给你；点右上角的刷新可以收取学校、公司、平台、国外朋友这些外部来信（按你的身份和世界观来，可能没有）。" : "还没寄过信。点右上角写一封：可以写给联系人，也可以写给任意邮箱地址；邮件几乎马上送到，书信要按距离走上几天（剧情时间）。"
      )
    );
  };
  render();
  return {
    el: el2,
    update: () => {
      render();
      side?.update();
    },
    destroy: () => side?.destroy(),
    ...side ? { showDetail: (f) => side.open(f) } : {}
  };
}
function readView(id) {
  return (phone) => {
    const app = phone.app;
    const body = h("div", { class: "sp-app-body sp-ml-read" });
    const el2 = h("div", { class: "sp-app-screen" }, nav(phone, "信"), body);
    let showOrig = true;
    const render = () => {
      const s = app.state;
      if (!s) return;
      const { mails, now: now2 } = app.mails();
      const m = mails.find((x) => x.id === id);
      if (!m) return body.replaceChildren(h("div", { class: "sp-empty" }, "这封信已失效（剧情回退了）"));
      if (m.to === "user" && m.delivered) app.markMailRead(m.id);
      const fromName = mailPartyName(m, "from", who2(s), "我");
      const toName = mailPartyName(m, "to", who2(s), "我");
      const addr = (side) => (side === "from" ? m.from : m.to) === "ext" && m.ext?.addr ? ` <${m.ext.addr}>` : (side === "from" ? m.from : m.to) === "user" && s.me?.email ? ` <${s.me.email}>` : "";
      const thread = mails.filter((x) => x.replyTo === m.eventId || m.replyTo === x.eventId);
      const text = m.translation && !showOrig ? m.translation : m.body;
      const trans = m.translation ? h("button", { class: "sp-ml-trans", onclick: () => (showOrig = !showOrig, render()) }, icon("globe", 13), showOrig ? "翻译成中文" : `显示原文（${m.lang?.toUpperCase()}）`) : null;
      const replyPre = {
        to: m.from === "user" ? m.to : m.from,
        style: m.style,
        replyTo: m.eventId,
        subject: m.subject ? `${m.lang && !/^zh/i.test(m.lang) ? "Re: " : "回复："}${m.subject.replace(/^(回复：|Re:\s*)/i, "")}` : "",
        ...m.ext ? { ext: m.ext, cat: m.cat } : {}
      };
      body.replaceChildren(
        ...nn(
          m.style === "email" ? h(
            "div",
            { class: "sp-ml-email" },
            h("h2", null, m.subject || "（无主题）"),
            h("div", { class: "sp-ml-head" }, partyAv(s, m, "from", 36), h("div", null, h("b", null, fromName), h("small", { class: "sp-ml-addr" }, addr("from")), h("div", { class: "sp-row-sub" }, `发给 ${toName}${addr("to")} · ${chatTimeLabel(m.at, now2)}`))),
            trans,
            h("div", { class: "sp-ml-text" }, text)
          ) : h(
            "div",
            { class: "sp-ml-paper", dataset: { paper: m.paper } },
            m.subject ? h("div", { class: "sp-ml-ptitle" }, m.subject) : null,
            trans,
            h("div", { class: "sp-ml-text" }, text),
            h("div", { class: "sp-ml-sign" }, fromName, h("small", null, chatTimeLabel(m.at, now2)))
          ),
          m.from === "user" && !m.delivered ? h("p", { class: "sp-hint" }, `还在路上，约 ${Math.max(1, Math.ceil((m.arrive - now2) / 60))} 小时后（剧情时间）送到。送到之前对方不知道信里写了什么。`) : null,
          thread.length ? h("div", { class: "sp-section-title" }, "往来") : null,
          ...thread.map((x) => h("button", { class: "sp-ml-thread", onclick: () => phone.openDetail(phone.activePane, readView(x.id)) }, `${mailPartyName(x, "from", who2(s), "我")}：${x.subject || x.body.slice(0, 20)}`)),
          h(
            "div",
            { class: "sp-api-row" },
            m.from !== "user" ? h("button", { class: "sp-btn-primary", onclick: () => phone.openDetail(phone.activePane, composeView(replyPre)) }, m.style === "email" ? "回复" : "回信") : null,
            h("button", { class: "sp-btn-plain", onclick: () => openShare(phone, { source: "mail", title: m.subject || "一封信", desc: (m.translation ?? m.body).slice(0, 600), author: fromName }) }, "分享"),
            h("button", { class: "sp-btn-plain", onclick: () => void app.addFav({ kind: "note", title: m.subject || `${fromName}的信`, desc: (m.translation ? `${m.body}

（翻译）${m.translation}` : m.body).slice(0, 1500), from: fromName, ref: m.id }).then((r) => phone.toast(r.ok ? "已收藏" : r.reason)) }, "收藏")
          )
        )
      );
    };
    render();
    return { el: el2, update: render };
  };
}
function composeView(pre) {
  return (phone) => {
    const app = phone.app;
    const back = phone.backFn(phone.creating);
    const s = app.state;
    let to = pre.to ?? "";
    let style = pre.style ?? "email";
    let distance = "near";
    let paper = "plain";
    const contacts = Object.values(s.people).filter((p) => s.contacts[p.id] && !p.status);
    const known = /* @__PURE__ */ new Map();
    for (const m of app.mails().mails) if (m.ext) known.set(`${m.ext.name}|${m.ext.addr}`, m.ext);
    const extName = h("input", { class: "sp-field", placeholder: "收件人名字（例如 教务处、Prof. Smith）", value: pre.ext?.name ?? "" });
    const extAddr = h("input", { class: "sp-field", placeholder: "邮箱地址（书信写收信地址）", value: pre.ext?.addr ?? "" });
    const subject = h("input", { class: "sp-field", placeholder: "主题（可选）", value: pre.subject ?? "" });
    const text = h("textarea", { class: "sp-field sp-ml-compose", rows: 10, placeholder: "写点什么……" });
    if (s.me?.mailSign && !pre.replyTo) text.value = `

${s.me.mailSign}`;
    const opts = h("div", { class: "sp-ml-opts" });
    const draw = () => opts.replaceChildren(
      h("div", { class: "sp-label" }, "寄给"),
      h(
        "div",
        { class: "sp-shop-tos" },
        ...contacts.map((p) => h("button", { class: `sp-chip sp-shop-to-chip${to === p.id ? " sp-on" : ""}`, onclick: () => (to = p.id, draw()) }, pav(s, p.id, 18), s.contacts[p.id]?.remark || p.name)),
        h("button", { class: `sp-chip${to === "ext" ? " sp-on" : ""}`, onclick: () => (to = "ext", draw()) }, icon("globe", 13), " 其他地址")
      ),
      ...to === "ext" ? [
        extName,
        extAddr,
        known.size ? h("div", { class: "sp-shop-tos" }, [...known.values()].slice(0, 8).map((k) => h("button", { class: "sp-chip", onclick: () => (extName.value = k.name, extAddr.value = k.addr) }, k.name))) : h("span")
      ] : [],
      h("div", { class: "sp-label" }, "方式"),
      h(
        "div",
        { class: "sp-shop-tos" },
        h("button", { class: `sp-chip${style === "email" ? " sp-on" : ""}`, onclick: () => (style = "email", draw()) }, icon("mail", 13), " 邮件（马上送到）"),
        h("button", { class: `sp-chip${style === "letter" ? " sp-on" : ""}`, onclick: () => (style = "letter", draw()) }, icon("note", 13), " 书信（要走几天）")
      ),
      ...style === "letter" ? [
        h("div", { class: "sp-label" }, "路程（按剧情时间送达）"),
        h("div", { class: "sp-shop-tos" }, Object.keys(DISTANCE).map((d) => h("button", { class: `sp-chip${distance === d ? " sp-on" : ""}`, onclick: () => (distance = d, draw()) }, `${DISTANCE[d].label} · ${Math.round(DISTANCE[d].minutes / 1440)} 天`))),
        h("div", { class: "sp-label" }, "信纸"),
        h("div", { class: "sp-ml-papers" }, PAPERS.map((p) => h("button", { class: `sp-ml-paperpick${paper === p.id ? " sp-on" : ""}`, dataset: { paper: p.id }, onclick: () => (paper = p.id, draw(), text.dataset.paper = p.id) }, p.label)))
      ] : []
    );
    draw();
    const send = async () => {
      if (!to) return phone.toast("选一个收信人");
      const ext = to === "ext" ? { name: extName.value.trim(), addr: extAddr.value.trim() } : void 0;
      const r = await app.sendMail({ to, style, subject: subject.value, body: text.value, distance, paper, ...pre.replyTo ? { replyTo: pre.replyTo } : {}, ...ext ? { ext, cat: pre.cat ?? "personal" } : {} });
      if (!r.ok) return phone.toast(r.reason);
      phone.toast(style === "email" ? "邮件已发送" : `信寄出去了，约 ${Math.round(DISTANCE[distance].minutes / 1440)} 天后送到`);
      back();
    };
    const from = h("div", { class: "sp-row-sub" }, `发件人：我${s.me?.email ? ` <${s.me.email}>` : "（在“我的邮箱”里可以设置地址和签名）"}`);
    const el2 = h(
      "div",
      { class: "sp-app-screen" },
      nav(phone, pre.replyTo ? "回信" : "写信", h("button", { class: "sp-nav-text", onclick: () => void send() }, "寄出")),
      h("div", { class: "sp-app-body sp-form sp-ml-write" }, from, opts, subject, text, h("p", { class: "sp-hint" }, "信送到之前，对方不知道内容；送到后对方会按自己的作息、性格或办事方式决定什么时候看、要不要回。写给外部地址的邮件，对方也可能自动回复、过几天才回，地址不对会退信。"))
    );
    return { el: el2 };
  };
}
function mailMeView(phone) {
  const app = phone.app;
  const s = app.state;
  const addr = h("input", { class: "sp-field", placeholder: "例如 lin@example.com", value: s?.me?.email ?? "" });
  const sign = h("textarea", { class: "sp-field", rows: 3, placeholder: "签名（写信时自动加在末尾，可以不写）" });
  sign.value = s?.me?.mailSign ?? "";
  const save = async () => {
    const a = addr.value.trim();
    if (a && !/^[^\s@]+@[^\s@]+$/.test(a)) return phone.toast("邮箱地址格式不对");
    const r = await app.setMe({ email: a, mailSign: sign.value.trim().slice(0, 200) });
    phone.toast(r.ok ? "已保存" : r.reason);
  };
  const el2 = h(
    "div",
    { class: "sp-app-screen" },
    nav(phone, "我的邮箱", h("button", { class: "sp-nav-text", onclick: () => void save() }, "保存")),
    h("div", { class: "sp-app-body sp-form sp-ml-write" }, h("div", { class: "sp-label" }, "邮箱地址"), addr, h("div", { class: "sp-label" }, "签名"), sign, h("p", { class: "sp-hint" }, "外部来信（学校、公司、平台、国外的朋友）按你在酒馆里的用户设定和世界观来；点信件首页右上角的刷新收取。"))
  );
  return { el: el2 };
}

// src/core/music.ts
function parseLyrics(raw) {
  const out = [];
  let title;
  let artist;
  let synced = false;
  for (const line of String(raw ?? "").replace(/\r/g, "").split("\n")) {
    const meta = /^\[(ti|ar|al|by|offset|length|re|ve):([^\]]*)\]\s*$/i.exec(line.trim());
    if (meta) {
      if (meta[1].toLowerCase() === "ti") title = meta[2].trim();
      if (meta[1].toLowerCase() === "ar") artist = meta[2].trim();
      continue;
    }
    const tags = [...line.matchAll(/\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g)];
    const text = line.replace(/\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/g, "").trim();
    if (tags.length) {
      synced = true;
      for (const m of tags) out.push({ t: Number(m[1]) * 60 + Number(m[2].replace(":", ".")), text });
    } else if (text) out.push({ t: -1, text });
  }
  if (synced) {
    const timed = out.filter((l) => l.t >= 0).sort((a, b) => a.t - b.t);
    return { lines: timed, synced, ...title ? { title } : {}, ...artist ? { artist } : {} };
  }
  return { lines: out, synced, ...title ? { title } : {}, ...artist ? { artist } : {} };
}
function lineAt(lines, sec) {
  let idx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].t <= sec + 0.15) idx = i;
    else break;
  }
  return idx;
}
function describeFeel(f) {
  if (!f) return "";
  const tempo = f.bpm < 75 ? "很慢" : f.bpm < 100 ? "偏慢" : f.bpm < 125 ? "中速" : f.bpm < 150 ? "偏快" : "很快";
  const energy = f.energy < 0.3 ? "安静、轻" : f.energy < 0.55 ? "不吵不闹" : f.energy < 0.75 ? "比较有劲" : "很响、很满";
  const dyn = f.dynamics > 0.55 ? "起伏很大（有安静的段落也有爆发）" : f.dynamics > 0.3 ? "有一些起伏" : "从头到尾比较平";
  const tone = f.bright > 0.6 ? "声音偏亮" : f.bright < 0.35 ? "声音偏暗、偏厚" : "";
  return `节奏${tempo}（约 ${Math.round(f.bpm)} BPM），${energy}，${dyn}${tone ? `，${tone}` : ""}`;
}
function analyzeSamples(data, rate) {
  const hop = Math.max(1, Math.round(rate / 100));
  const frames = [];
  let zc = 0;
  for (let i = 0; i + hop <= data.length; i += hop) {
    let s = 0;
    for (let j = i; j < i + hop; j++) {
      const v = data[j];
      s += v * v;
      if (j > i && v >= 0 !== data[j - 1] >= 0) zc++;
    }
    frames.push(Math.sqrt(s / hop));
  }
  if (frames.length < 50) return { bpm: 100, energy: 0.3, dynamics: 0.2, bright: 0.5 };
  const sorted = [...frames].sort((a, b) => a - b);
  const q = (p) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
  const rms = frames.reduce((a, b) => a + b, 0) / frames.length;
  const energy = Math.min(1, rms / 0.25);
  const dynamics = Math.min(1, (q(0.9) - q(0.2)) / Math.max(0.02, q(0.9)));
  const bright = Math.min(1, zc / data.length / 0.12);
  const onset = frames.map((v, i) => Math.max(0, v - (frames[i - 1] ?? v)));
  let best = 0;
  let bestLag = 50;
  for (let lag = 33; lag <= 100; lag++) {
    let s = 0;
    for (let i = lag; i < onset.length; i++) s += onset[i] * onset[i - lag];
    const bpm = 6e3 / lag;
    const w = 1 - Math.min(0.3, Math.abs(bpm - 110) / 400);
    if (s * w > best) {
      best = s * w;
      bestLag = lag;
    }
  }
  return { bpm: 6e3 / bestLag, energy, dynamics, bright };
}
function parseMusicLink(raw) {
  const url = raw.trim();
  if (!/^https?:\/\//i.test(url)) return null;
  let m;
  if ((m = /music\.163\.com\/.*?song\?id=(\d+)/.exec(url)) || (m = /music\.163\.com\/song\/(\d+)/.exec(url)) || (m = /y\.music\.163\.com\/m\/song\?id=(\d+)/.exec(url))) return { platform: "网易云音乐", embed: `https://music.163.com/outchain/player?type=2&id=${m[1]}&auto=0&height=66`, url };
  if (m = /open\.spotify\.com\/(?:intl-\w+\/)?track\/([A-Za-z0-9]+)/.exec(url)) return { platform: "Spotify", embed: `https://open.spotify.com/embed/track/${m[1]}`, url };
  if (m = /bilibili\.com\/video\/(BV[A-Za-z0-9]+)/.exec(url)) return { platform: "哔哩哔哩", embed: `https://player.bilibili.com/player.html?bvid=${m[1]}&autoplay=0`, url };
  if (m = /(?:youtube\.com\/watch\?v=|youtu\.be\/)([\w-]{6,})/.exec(url)) return { platform: "YouTube", embed: `https://www.youtube.com/embed/${m[1]}`, url };
  if (/y\.qq\.com|i\.y\.qq\.com/.test(url)) return { platform: "QQ 音乐", url };
  if (/music\.apple\.com/.test(url)) return { platform: "Apple Music", url, embed: url.replace("music.apple.com", "embed.music.apple.com") };
  if (/kugou\.com/.test(url)) return { platform: "酷狗音乐", url };
  return { platform: "链接", url };
}
function songShareDesc(t, lines = []) {
  const parts2 = [`《${t.title}》${t.artist ? ` - ${t.artist}` : ""}`];
  const feel = describeFeel(t.feel);
  if (feel) parts2.push(`听感：${feel}`);
  if (t.note) parts2.push(`{{user}} 写的：${t.note}`);
  if (lines.length) parts2.push(`分享的歌词：
${lines.slice(0, 8).join("\n")}`);
  return parts2.join("\n");
}

// src/ui/music-store.ts
var DB3 = "stphone-music";
var META2 = "meta";
var FILES = "files";
var MAX_SONG = 60 * 1024 * 1024;
var dbp3 = null;
function db3() {
  dbp3 ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB3, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(META2, { keyPath: "id" });
      req.result.createObjectStore(FILES, { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("无法打开音乐库"));
  });
  return dbp3;
}
function tx3(store, mode, fn) {
  return db3().then(
    (d) => new Promise((resolve, reject) => {
      const t = d.transaction(store, mode);
      const req = fn(t.objectStore(store));
      t.oncomplete = () => resolve(req ? req.result : void 0);
      t.onerror = () => reject(t.error ?? new Error("音乐库读写失败"));
    })
  );
}
var newId2 = () => `mu_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
async function listTracks() {
  const all = await tx3(META2, "readonly", (s) => s.getAll()) ?? [];
  return all.sort((a, b) => b.added - a.added);
}
async function getTrack(id) {
  return await tx3(META2, "readonly", (s) => s.get(id));
}
async function saveTrack(t) {
  await tx3(META2, "readwrite", (s) => void s.put(t));
}
async function deleteTrack(id) {
  await tx3(META2, "readwrite", (s) => void s.delete(id));
  await tx3(FILES, "readwrite", (s) => void s.delete(id));
}
async function trackBlob(id) {
  const r = await tx3(FILES, "readonly", (s) => s.get(id));
  return r?.blob;
}
function guessName(file) {
  const base2 = file.replace(/\.[^.]+$/, "").replace(/_/g, " ").trim();
  const m = /^(.+?)\s+-\s+(.+)$/.exec(base2);
  return m ? { artist: m[1].trim(), title: m[2].trim() } : { title: base2, artist: "" };
}
async function importFiles(files) {
  const added = [];
  const failed = [];
  const lrcs = /* @__PURE__ */ new Map();
  for (const f of files) if (/\.(lrc|txt)$/i.test(f.name)) lrcs.set(f.name.replace(/\.[^.]+$/, ""), f);
  for (const f of files) {
    if (/\.(lrc|txt)$/i.test(f.name)) continue;
    if (!/^audio\//.test(f.type) && !/\.(mp3|m4a|aac|ogg|oga|opus|flac|wav|webm)$/i.test(f.name)) {
      failed.push(`${f.name}（不是音频）`);
      continue;
    }
    if (f.size > MAX_SONG) {
      failed.push(`${f.name}（超过 60 MB）`);
      continue;
    }
    const base2 = f.name.replace(/\.[^.]+$/, "");
    const lrc = lrcs.get(base2);
    const t = { id: newId2(), ...guessName(f.name), album: "", kind: "file", mime: f.type || "audio/mpeg", size: f.size, lyrics: lrc ? await lrc.text() : "", added: Date.now(), played: 0, plays: 0 };
    await tx3(FILES, "readwrite", (s) => void s.put({ id: t.id, blob: f }));
    await saveTrack(t);
    added.push(t);
  }
  void (async () => {
    for (const t of added) {
      try {
        const info = await analyzeBlob(await trackBlob(t.id));
        if (info) await saveTrack({ ...await getTrack(t.id) ?? t, feel: info.feel, duration: info.duration });
      } catch {
      }
    }
    listeners.forEach((f) => f());
  })();
  return { added, failed };
}
async function addLink(raw, title, artist) {
  const info = parseMusicLink(raw);
  if (!info) return "链接要以 http 开头";
  const t = { id: newId2(), title: title.trim() || "未命名", artist: artist.trim(), album: "", kind: "link", url: info.url, platform: info.platform, ...info.embed ? { embed: info.embed } : {}, lyrics: "", added: Date.now(), played: 0, plays: 0 };
  await saveTrack(t);
  return t;
}
async function analyzeBlob(blob) {
  if (!blob) return null;
  const AC = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  if (!AC) return null;
  const ctx2 = new AC();
  try {
    const buf = await ctx2.decodeAudioData(await blob.arrayBuffer());
    const rate = buf.sampleRate;
    const n = Math.min(buf.length, rate * 90);
    const start2 = buf.length > rate * 120 ? Math.floor(rate * 20) : 0;
    const mono = new Float32Array(Math.min(n, buf.length - start2));
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < mono.length; i++) mono[i] += d[start2 + i] / buf.numberOfChannels;
    }
    return { feel: analyzeSamples(mono, rate), duration: buf.duration };
  } finally {
    void ctx2.close?.();
  }
}
function pickAudioFiles() {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "audio/*,.mp3,.m4a,.aac,.ogg,.opus,.flac,.wav,.lrc";
    input.multiple = true;
    input.style.display = "none";
    document.body.append(input);
    input.addEventListener("change", () => (resolve([...input.files ?? []]), input.remove()));
    input.click();
  });
}
function pickLyricFile() {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".lrc,.txt,text/plain";
    input.addEventListener("change", () => {
      const f = input.files?.[0];
      if (!f) return resolve(null);
      void f.text().then(resolve, () => resolve(null));
      input.remove();
    });
    input.style.display = "none";
    document.body.append(input);
    input.click();
  });
}
var listeners = /* @__PURE__ */ new Set();
function onMusic(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
var emit = () => listeners.forEach((f) => f());
var Player = class {
  audio = new Audio();
  queue = [];
  current = null;
  mode = "order";
  url = "";
  /** 一起听：和谁（人物 ID） */
  together = null;
  onTrackStart;
  constructor() {
    this.audio.preload = "metadata";
    for (const ev of ["play", "pause", "timeupdate", "loadedmetadata", "ended", "error"]) this.audio.addEventListener(ev, () => emit());
    this.audio.addEventListener("ended", () => void this.next(true));
  }
  get playing() {
    return !!this.current && (this.current.kind === "link" || !this.audio.paused);
  }
  async play(id, queue) {
    if (queue) this.queue = queue;
    const t = await getTrack(id);
    if (!t) return "这首歌不在了";
    this.audio.pause();
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = "";
    this.current = t;
    t.played = Date.now();
    t.plays += 1;
    void saveTrack(t);
    if (t.kind === "file") {
      const blob = await trackBlob(t.id);
      if (!blob) return "找不到音频文件";
      this.url = URL.createObjectURL(blob);
      this.audio.src = this.url;
      try {
        await this.audio.play();
      } catch {
        emit();
        return "浏览器没有允许自动播放，点一下播放键";
      }
    } else this.audio.removeAttribute("src");
    this.onTrackStart?.(t);
    emit();
    return null;
  }
  toggle() {
    if (!this.current || this.current.kind !== "file") return;
    if (this.audio.paused) void this.audio.play().catch(() => {
    });
    else this.audio.pause();
  }
  async next(auto = false) {
    if (!this.current || !this.queue.length) return;
    if (auto && this.mode === "one") {
      this.audio.currentTime = 0;
      void this.audio.play().catch(() => {
      });
      return;
    }
    const i = this.queue.indexOf(this.current.id);
    const n = this.mode === "shuffle" ? Math.floor(Math.random() * this.queue.length) : (i + 1) % this.queue.length;
    if (auto && this.mode === "order" && i === this.queue.length - 1) return;
    await this.play(this.queue[n]);
  }
  async prev() {
    if (!this.current || !this.queue.length) return;
    if (this.audio.currentTime > 4) {
      this.audio.currentTime = 0;
      return;
    }
    const i = this.queue.indexOf(this.current.id);
    await this.play(this.queue[(i - 1 + this.queue.length) % this.queue.length]);
  }
  stop() {
    this.audio.pause();
    this.current = null;
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = "";
    emit();
  }
  /** 资料改了（歌名、歌词）：正在放的也更新 */
  async refresh(id) {
    if (this.current?.id === id) this.current = await getTrack(id) ?? this.current;
    emit();
  }
};
var player = new Player();
function fmtTime(s) {
  if (!Number.isFinite(s) || s < 0) return "0:00";
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
}

// src/ui/music-app.ts
function coverEl(t, size) {
  const el2 = h("div", { class: "sp-mu-cover", style: { width: `${size}px`, height: `${size}px`, background: `linear-gradient(145deg, ${avatarColor(t?.title ?? "")}, ${avatarColor(t?.artist || "x")})` } }, t?.cover ? null : icon("music", Math.round(size * 0.38)));
  if (t?.cover) void imageUrl(t.cover).then((u) => u && (el2.style.backgroundImage = `url("${u}")`));
  return el2;
}
function shareOf(t, lines = [], together = false) {
  return { source: "music", title: `${together ? "一起听：" : ""}《${t.title}》${t.artist ? ` - ${t.artist}` : ""}`, desc: songShareDesc(t, lines), author: t.artist };
}
function installMusic(phone) {
  player.onTrackStart = (t) => {
    if (player.together && phone.app.state?.people[player.together]) void phone.app.sendShare({ dm: player.together }, shareOf(t, [], true));
  };
  return () => player.stop();
}
function musicApp(phone) {
  const pane = phone.creating;
  const wide = pane.width >= WIDE;
  let tab = "all";
  let q = "";
  const side = wide ? split(phone, pane, () => h("div", { class: "sp-empty" }, "选一首歌")) : null;
  const openPlayer = () => side ? side.open(playerView, { replace: true }) : void pane.push(playerView);
  const addBtn = h("button", { class: "sp-nav-btn", "aria-label": "添加音乐", title: "添加音乐" }, icon("plus"));
  addBtn.onclick = () => popMenu(phone, pane, addBtn, [
    {
      label: "上传音频（可带 .lrc 歌词）",
      glyph: "import",
      run: async () => {
        const files = await pickAudioFiles();
        if (!files.length) return;
        const r = await importFiles(files);
        phone.toast(`${r.added.length ? `加了 ${r.added.length} 首` : "没有加进来"}${r.failed.length ? `；${r.failed.join("、")}` : ""}`, 3200);
        void render();
      }
    },
    {
      label: "添加平台链接",
      glyph: "link",
      run: async () => {
        const v = await sheet(phone, "添加平台链接", [{ label: "链接", placeholder: "网易云、QQ 音乐、Spotify、B 站、YouTube 的歌曲链接" }, { label: "歌名", placeholder: "链接里读不到歌名，手动写一下" }, { label: "歌手", placeholder: "可选" }], "添加");
        if (!v) return;
        const r = await addLink(v[0], v[1], v[2]);
        if (typeof r === "string") return phone.toast(r);
        phone.toast(r.embed ? `已添加（${r.platform}，可以在这里播放）` : `已添加（${r.platform} 只能跳转过去听）`);
        void render();
      }
    }
  ]);
  const search = h("input", { class: "sp-shop-search-in", placeholder: "搜歌名、歌手、歌词", oninput: () => (q = search.value.trim(), void render()) });
  const seg = h("div", { class: "sp-sq-seg sp-cal-seg" });
  const body = h("div", { class: "sp-app-body sp-mu" });
  const mini = h("button", { class: "sp-mu-mini sp-hidden", onclick: openPlayer });
  const master = h("div", { class: "sp-master sp-mu-master" }, nav(phone, "音乐", addBtn), h("div", { class: "sp-srch-bar" }, h("div", { class: "sp-shop-search" }, icon("search", 16), search)), seg, body, mini);
  const el2 = h("div", { class: `sp-app-screen${wide ? " sp-two-col" : ""}` }, master, side?.el ?? null);
  const renderMini = () => {
    const t = player.current;
    mini.classList.toggle("sp-hidden", !t);
    if (!t) return;
    mini.replaceChildren(
      ...nn(
        coverEl(t, 36),
        h("span", { class: "sp-mu-mini-t" }, h("b", null, t.title), h("small", null, player.together && phone.app.state ? `和 ${displayName(phone.app.state, player.together)} 一起听` : t.artist || t.platform || "")),
        t.kind === "file" ? h("span", { class: "sp-mu-mini-btn", role: "button", "aria-label": player.audio.paused ? "播放" : "暂停", onclick: (e) => (e.stopPropagation(), player.toggle()) }, icon(player.audio.paused ? "play" : "pause", 18)) : null,
        h("span", { class: "sp-mu-mini-btn", role: "button", "aria-label": "下一首", onclick: (e) => (e.stopPropagation(), void player.next()) }, icon("next", 18))
      )
    );
  };
  const render = async () => {
    const all = await listTracks();
    seg.replaceChildren(
      ...["all", "fav", "recent"].map((k) => h("button", { class: tab === k ? "sp-on" : "", onclick: () => (tab = k, void render()) }, k === "all" ? `全部 · ${all.length}` : k === "fav" ? "喜欢" : "最近播放"))
    );
    const low = q.toLowerCase();
    let list = all.filter((t) => !low || `${t.title} ${t.artist} ${t.album} ${t.lyrics}`.toLowerCase().includes(low));
    if (tab === "fav") list = list.filter((t) => t.fav);
    if (tab === "recent") list = list.filter((t) => t.played).sort((a, b) => b.played - a.played).slice(0, 30);
    const ids = list.map((t) => t.id);
    body.replaceChildren(
      list.length ? h(
        "ul",
        { class: "sp-mu-list" },
        list.map(
          (t) => h(
            "li",
            null,
            h(
              "button",
              {
                class: `sp-mu-row${player.current?.id === t.id ? " sp-on" : ""}`,
                onclick: async () => {
                  const err = await player.play(t.id, ids);
                  if (err) phone.toast(err);
                  openPlayer();
                }
              },
              coverEl(t, 42),
              h("span", { class: "sp-mu-row-t" }, h("b", null, t.title), h("small", null, [t.artist || "未知歌手", t.kind === "link" ? t.platform : t.duration ? fmtTime(t.duration) : "", t.lyrics ? "有歌词" : ""].filter(Boolean).join(" · "))),
              player.current?.id === t.id ? icon("headphones", 16) : null
            )
          )
        )
      ) : h("div", { class: "sp-empty" }, all.length ? "没有符合的歌" : "还没有歌。右上角“+”上传本地音频（mp3、m4a、flac……，同名的 .lrc 一起选上会自动配上歌词），或者添加平台链接。音乐库存在这个浏览器里，所有聊天共用。")
    );
    renderMini();
  };
  void render();
  const off = onMusic(() => {
    renderMini();
    body.querySelectorAll(".sp-mu-row").forEach((b) => b.classList.remove("sp-on"));
  });
  return {
    el: el2,
    update: () => {
      renderMini();
      side?.update();
    },
    destroy: () => {
      off();
      side?.destroy();
    },
    ...side ? { showDetail: (f) => side.open(f) } : {}
  };
}
function playerView(phone) {
  const app = phone.app;
  const body = h("div", { class: "sp-app-body sp-mu-player" });
  const editBtn = h("button", { class: "sp-nav-btn", "aria-label": "编辑歌曲", title: "编辑歌名、封面、歌词" }, icon("edit"));
  const el2 = h("div", { class: "sp-app-screen" }, nav(phone, "正在播放", editBtn), body);
  let selecting = false;
  const picked = /* @__PURE__ */ new Set();
  let lastLine = -2;
  let lastId = "";
  const head = h("div", { class: "sp-mu-head" });
  const embed = h("div", { class: "sp-mu-embed" });
  const seek = h("input", { type: "range", class: "sp-mu-seek", min: 0, max: 1e3, value: 0 });
  const tNow = h("span");
  const tAll = h("span");
  const ctrls = h("div", { class: "sp-mu-ctrls" });
  const lyr = h("div", { class: "sp-mu-lyrics" });
  const acts = h("div", { class: "sp-mu-acts" });
  let dragging = false;
  seek.addEventListener("input", () => dragging = true);
  seek.addEventListener("change", () => {
    dragging = false;
    const d = player.audio.duration;
    if (Number.isFinite(d)) player.audio.currentTime = Number(seek.value) / 1e3 * d;
  });
  editBtn.onclick = () => player.current && phone.openDetail(phone.activePane, editView(player.current.id));
  body.append(head, embed, h("div", { class: "sp-mu-progress" }, seek, h("div", { class: "sp-mu-times" }, tNow, tAll)), ctrls, acts, lyr);
  const drawLyrics = (t) => {
    const parsed = parseLyrics(t.lyrics);
    lyr.dataset.synced = String(parsed.synced);
    if (!parsed.lines.length) {
      lyr.replaceChildren(h("div", { class: "sp-empty sp-mu-nolyr" }, "没有歌词。右上角编辑里可以导入 .lrc 文件，或者把歌词粘贴进去（带 [00:12.00] 这样的时间就会跟着唱）。"));
      return;
    }
    lyr.replaceChildren(
      ...parsed.lines.map(
        (l, i) => h(
          "button",
          {
            class: `sp-mu-line${picked.has(i) ? " sp-picked" : ""}`,
            dataset: { i: String(i) },
            onclick: () => {
              if (selecting) {
                if (picked.has(i)) picked.delete(i);
                else if (picked.size < 8) picked.add(i);
                else phone.toast("一次最多分享 8 句");
                drawActs(t);
                drawLyrics(t);
                return;
              }
              if (parsed.synced && t.kind === "file" && l.t >= 0) player.audio.currentTime = l.t;
            }
          },
          l.text || "♪"
        )
      )
    );
    lastLine = -2;
  };
  const drawActs = (t) => {
    const s = app.state;
    const lines = parseLyrics(t.lyrics).lines;
    acts.replaceChildren(
      ...nn(
        selecting ? h("button", { class: "sp-btn-primary", onclick: () => {
          const chosen = [...picked].sort((a, b) => a - b).map((i) => lines[i]?.text ?? "").filter(Boolean);
          if (!chosen.length) return phone.toast("点歌词选几句");
          openShare(phone, shareOf(t, chosen));
          selecting = false;
          picked.clear();
          drawActs(t);
          drawLyrics(t);
        } }, `分享这 ${picked.size} 句`) : h("button", { class: "sp-btn-primary", onclick: () => openShare(phone, shareOf(t)) }, icon("share", 14), " 分享这首歌"),
        lines.length ? h("button", { class: `sp-btn-plain${selecting ? " sp-on" : ""}`, onclick: () => (selecting = !selecting, picked.clear(), drawActs(t), drawLyrics(t)) }, selecting ? "取消" : "选歌词分享") : null,
        s ? player.together ? h("button", { class: "sp-btn-plain", onclick: () => (player.together = null, phone.toast("不一起听了"), drawActs(t)) }, `结束和 ${displayName(s, player.together)} 一起听`) : h("button", { class: "sp-btn-plain", onclick: async () => {
          const people = Object.values(s.people).filter((p) => s.contacts[p.id] && !s.contacts[p.id].blocked && !p.status).map((p) => ({ id: p.id, name: s.contacts[p.id]?.remark || p.name }));
          if (!people.length) return phone.toast("还没有联系人");
          const who3 = await pickPerson(phone, "和谁一起听？", people);
          if (!who3) return;
          player.together = who3;
          const r = await app.sendShare({ dm: who3 }, shareOf(t, [], true), "一起听吗");
          phone.toast(r.ok ? "发给 TA 了：之后换歌都会告诉 TA" : r.reason);
          drawActs(t);
        } }, icon("headphones", 14), " 一起听") : null
      )
    );
  };
  const draw = () => {
    const t = player.current;
    if (!t) {
      head.replaceChildren(h("div", { class: "sp-empty" }, "还没有在放歌"));
      embed.replaceChildren();
      ctrls.replaceChildren();
      acts.replaceChildren();
      lyr.replaceChildren();
      return;
    }
    if (t.id !== lastId) {
      lastId = t.id;
      selecting = false;
      picked.clear();
      const feel = describeFeel(t.feel);
      head.replaceChildren(coverEl(t, 168), h("div", { class: "sp-mu-title" }, h("b", null, t.title), h("span", null, [t.artist || "未知歌手", t.album].filter(Boolean).join(" · ")), feel ? h("small", null, feel) : null));
      embed.replaceChildren(
        ...t.kind === "link" ? nn(
          t.embed ? h("iframe", { class: "sp-mu-iframe", src: t.embed, allow: "autoplay; encrypted-media", loading: "lazy", referrerpolicy: "no-referrer", title: t.title }) : null,
          h("a", { class: "sp-btn-plain sp-mu-open", href: t.url, target: "_blank", rel: "noopener" }, `在${t.platform}打开`),
          h("p", { class: "sp-hint" }, "平台的播放器读不到播放进度，歌词不会跟着滚动。")
        ) : []
      );
      drawLyrics(t);
      drawActs(t);
    }
    const isFile = t.kind === "file";
    el2.classList.toggle("sp-mu-link", !isFile);
    const d = player.audio.duration;
    const cur2 = player.audio.currentTime;
    if (isFile && !dragging && Number.isFinite(d) && d > 0) seek.value = String(Math.round(cur2 / d * 1e3));
    tNow.textContent = isFile ? fmtTime(cur2) : "";
    tAll.textContent = isFile ? fmtTime(d) : "";
    ctrls.replaceChildren(
      h("button", { class: "sp-mu-btn sp-mu-mode", "aria-label": "播放模式", title: player.mode === "order" ? "顺序播放" : player.mode === "one" ? "单曲循环" : "随机播放", onclick: () => (player.mode = player.mode === "order" ? "one" : player.mode === "one" ? "shuffle" : "order", draw(), phone.toast(player.mode === "order" ? "顺序播放" : player.mode === "one" ? "单曲循环" : "随机播放")) }, icon(player.mode === "shuffle" ? "shuffle" : "repeat", 18), player.mode === "one" ? h("i", null, "1") : null),
      h("button", { class: "sp-mu-btn", "aria-label": "上一首", onclick: () => void player.prev() }, icon("prev", 24)),
      h("button", { class: "sp-mu-btn sp-mu-big", "aria-label": player.audio.paused ? "播放" : "暂停", disabled: !isFile, onclick: () => player.toggle() }, icon(isFile && !player.audio.paused ? "pause" : "play", 28)),
      h("button", { class: "sp-mu-btn", "aria-label": "下一首", onclick: () => void player.next() }, icon("next", 24)),
      h("button", { class: `sp-mu-btn${t.fav ? " sp-on" : ""}`, "aria-label": "喜欢", onclick: async () => {
        t.fav = !t.fav;
        await saveTrack(t);
        await player.refresh(t.id);
        draw();
      } }, icon(t.fav ? "heart" : "heart2", 20))
    );
    if (lyr.dataset.synced === "true" && isFile) {
      const i = lineAt(parseLyrics(t.lyrics).lines, cur2);
      if (i !== lastLine) {
        lastLine = i;
        lyr.querySelectorAll(".sp-mu-line.sp-on").forEach((x) => x.classList.remove("sp-on"));
        const line = lyr.querySelector(`.sp-mu-line[data-i="${i}"]`);
        if (line) {
          line.classList.add("sp-on");
          if (!selecting) lyr.scrollTo({ top: line.offsetTop - lyr.clientHeight / 2 + line.clientHeight / 2, behavior: "smooth" });
        }
      }
    }
  };
  draw();
  const off = onMusic(draw);
  return { el: el2, update: draw, destroy: off };
}
function editView(id) {
  return (phone) => {
    const back = phone.backFn(phone.creating);
    const body = h("div", { class: "sp-app-body sp-form sp-mu-edit" });
    const title = h("input", { class: "sp-field", placeholder: "歌名" });
    const artist = h("input", { class: "sp-field", placeholder: "歌手" });
    const album = h("input", { class: "sp-field", placeholder: "专辑（可选）" });
    const lyrics = h("textarea", { class: "sp-field sp-mu-lyr-in", rows: 10, placeholder: "粘贴歌词。带时间的 LRC（[00:12.00]第一句）会跟着唱；不带时间的也能看、能分享。" });
    const coverBox = h("div", { class: "sp-mu-edit-cover" });
    let track;
    const save = async () => {
      if (!track) return;
      const parsed = parseLyrics(lyrics.value);
      track = { ...track, title: title.value.trim() || track.title, artist: artist.value.trim(), album: album.value.trim(), lyrics: lyrics.value.slice(0, 6e4) };
      if (!artist.value.trim() && parsed.artist) track.artist = parsed.artist;
      await saveTrack(track);
      await player.refresh(track.id);
      phone.toast("已保存");
      back();
    };
    const el2 = h("div", { class: "sp-app-screen" }, nav(phone, "编辑歌曲", h("button", { class: "sp-nav-text", onclick: () => void save() }, "保存")), body);
    void getTrack(id).then((t) => {
      if (!t) return body.replaceChildren(h("div", { class: "sp-empty" }, "这首歌不在了"));
      track = t;
      title.value = t.title;
      artist.value = t.artist;
      album.value = t.album;
      lyrics.value = t.lyrics;
      const drawCover = () => coverBox.replaceChildren(coverEl(track, 72), h("button", { class: "sp-btn-plain", onclick: async () => {
        const a = await chooseImage(phone, "photo", "选封面", track.cover);
        if (a === null) return;
        track = { ...track, cover: a };
        drawCover();
      } }, "换封面"));
      drawCover();
      body.replaceChildren(
        ...nn(
          coverBox,
          h("label", { class: "sp-label" }, "歌名", title),
          h("label", { class: "sp-label" }, "歌手", artist),
          h("label", { class: "sp-label" }, "专辑", album),
          h("div", { class: "sp-label sp-mu-lyr-label" }, "歌词", h("button", { class: "sp-mini-btn", onclick: async () => {
            const txt = await pickLyricFile();
            if (txt !== null) lyrics.value = txt;
          } }, "导入 .lrc")),
          lyrics,
          h("p", { class: "sp-hint" }, "歌词只在你的手机里。分享给 TA 时，只发你选中的那几句；歌名、歌手和听感（节奏快慢、安静还是激烈）也会一起发过去，音频本身不会发。"),
          t.kind === "link" ? h("p", { class: "sp-hint" }, `链接：${t.url}`) : null,
          h("button", { class: "sp-cell sp-danger", onclick: async () => {
            if (!confirm(`删除《${t.title}》？`)) return;
            if (player.current?.id === t.id) player.stop();
            await deleteTrack(t.id);
            phone.toast("已删除");
            back();
          } }, "删除这首歌")
        )
      );
    });
    return { el: el2 };
  };
}

// src/ui/dating-app.ts
function face(nick, size, photo) {
  const el2 = h("span", { class: "sp-dt-face", style: { width: `${size}px`, height: `${size}px`, fontSize: `${Math.round(size * 0.42)}px`, background: `linear-gradient(140deg, ${avatarColor(nick)}, ${avatarColor(`${nick}~`)})` } }, photo ? "" : [...nick][0] ?? "?");
  if (photo) void imageUrl(photo).then((u) => u && (el2.style.backgroundImage = `url("${u}")`));
  return el2;
}
var GENDER = { male: "男", female: "女", other: "" };
function datingApp(phone) {
  const pane = phone.creating;
  const app = phone.app;
  let tab = "find";
  const seg = h("div", { class: "sp-sq-seg sp-cal-seg" });
  const body = h("div", { class: "sp-app-body sp-dt" });
  const el2 = h("div", { class: "sp-app-screen sp-dt-screen" }, nav(phone, "约会"), seg, body);
  let lastKey = "";
  const render = (force = false) => {
    const s = app.state;
    if (!s) return body.replaceChildren(h("div", { class: "sp-empty" }, "先在酒馆里打开一个聊天"));
    const d = s.dating;
    if (!d?.me) {
      seg.replaceChildren();
      if (!body.querySelector(".sp-dt-setup")) body.replaceChildren(setupForm(phone, null, () => render(true)));
      return;
    }
    const unread = d.matches.filter((m) => m.msgs.length > m.read && !m.ended).length;
    seg.replaceChildren(
      ...["find", "chats", "me"].map((k) => h("button", { class: tab === k ? "sp-on" : "", onclick: () => (tab = k, render(true)) }, k === "find" ? "发现" : k === "chats" ? `配对${unread ? ` · ${unread}` : ""}` : "我"))
    );
    const key = JSON.stringify([tab, d.profiles.filter((p) => !p.swiped).map((p) => p.id).slice(0, 3), d.matches.map((m) => [m.id, m.msgs.length, m.read, m.ended]), app.datingBusy.has("gen"), d.me, d.known]);
    if (!force && key === lastKey) return;
    lastKey = key;
    if (tab === "me") return body.replaceChildren(setupForm(phone, d.me, () => render(true)));
    if (tab === "chats") {
      const live = d.matches.filter((m) => !m.ended || m.msgs.length);
      const fresh = live.filter((m) => !m.msgs.length);
      const talks = live.filter((m) => m.msgs.length);
      const prof = (id) => d.profiles.find((p) => p.id === id);
      body.replaceChildren(
        ...nn(
          fresh.length ? h("div", { class: "sp-section-title" }, "新配对") : null,
          fresh.length ? h("div", { class: "sp-dt-fresh" }, fresh.map((m) => {
            const p = prof(m.id);
            return p ? h("button", { class: "sp-dt-freshone", onclick: () => pane.push(chatView2(m.id)) }, face(p.nick, 56), h("small", null, p.nick)) : null;
          }).filter((x) => !!x)) : null,
          talks.length ? h("div", { class: "sp-section-title" }, "聊天") : null,
          ...talks.map((m) => {
            const p = prof(m.id);
            if (!p) return null;
            const last = m.msgs.at(-1);
            return h("button", { class: `sp-dt-row${m.msgs.length > m.read ? " sp-unread" : ""}`, onclick: () => pane.push(chatView2(m.id)) }, face(p.nick, 46), h("span", { class: "sp-dt-row-t" }, h("b", null, p.nick), h("small", null, m.ended ? m.ended === "them" ? "对方取消了配对" : "你取消了配对" : app.datingBusy.has(m.id) ? "正在输入…" : `${last.who === "me" ? "你：" : ""}${last.text}`)));
          }),
          !live.length ? h("div", { class: "sp-empty" }, "还没有配对。去“发现”里右滑喜欢的人，对方也喜欢你就会配对。") : null
        )
      );
      return;
    }
    const left = d.profiles.filter((p) => !p.swiped);
    const likedMe = left.filter((p) => p.likedMe).length;
    if (!left.length) {
      body.replaceChildren(
        h(
          "div",
          { class: "sp-dt-empty" },
          icon("flame", 40),
          h("b", null, app.datingBusy.has("gen") ? "正在找附近的人…" : "附近暂时没有新的人了"),
          h("p", null, "刷新会调用一次模型，按你的匿名资料和剧情的世界观生成附近的人。"),
          h("button", { class: "sp-btn-primary", disabled: app.datingBusy.has("gen"), onclick: async () => {
            const e = await app.datingGenerate();
            if (e) phone.toast(e);
            render(true);
          } }, "刷新附近的人")
        )
      );
      return;
    }
    const top = left[0];
    const next = left[1];
    const stack = h("div", { class: "sp-dt-stack" }, next ? card2(next, false) : null, card2(top, true));
    const act = async (kind, from) => {
      const c = from ?? stack.querySelector(".sp-dt-card.sp-top");
      if (c) {
        c.classList.add(kind === "pass" ? "sp-out-l" : kind === "super" ? "sp-out-u" : "sp-out-r");
        await new Promise((r) => setTimeout(r, 260));
      }
      const matched = await app.datingSwipe(top.id, kind);
      render(true);
      if (matched) matchPop(phone, top, () => pane.push(chatView2(top.id)));
    };
    drag(stack.querySelector(".sp-dt-card.sp-top"), (kind) => void act(kind));
    body.replaceChildren(
      ...nn(
        likedMe ? h("div", { class: "sp-dt-likes" }, icon("heart", 13), ` 有 ${likedMe} 个人先喜欢了你，继续刷就会遇到`) : null,
        stack,
        h(
          "div",
          { class: "sp-dt-btns" },
          h("button", { class: "sp-dt-btn sp-pass", "aria-label": "跳过", onclick: () => void act("pass") }, icon("close", 26)),
          h("button", { class: "sp-dt-btn sp-super", "aria-label": "超级喜欢", onclick: () => void act("super") }, icon("star", 22)),
          h("button", { class: "sp-dt-btn sp-like", "aria-label": "喜欢", onclick: () => void act("like") }, icon("heart", 26))
        )
      )
    );
  };
  render(true);
  return { el: el2, update: () => render() };
}
function card2(p, top) {
  return h(
    "div",
    { class: `sp-dt-card${top ? " sp-top" : ""}` },
    h(
      "div",
      { class: "sp-dt-photo", style: { background: `linear-gradient(160deg, ${avatarColor(p.nick)}, ${avatarColor(`${p.nick}~`)})` } },
      h("span", { class: "sp-dt-initial" }, [...p.nick][0] ?? "?"),
      p.look ? h("span", { class: "sp-dt-look" }, icon("photo", 12), p.look) : null,
      h("i", { class: "sp-dt-stamp sp-yes" }, "喜欢"),
      h("i", { class: "sp-dt-stamp sp-no" }, "跳过")
    ),
    h(
      "div",
      { class: "sp-dt-info" },
      h("div", { class: "sp-dt-name" }, h("b", null, p.nick), h("span", null, `${p.age}${GENDER[p.gender] ? ` · ${GENDER[p.gender]}` : ""}`), h("small", null, `${p.dist < 1 ? "1 公里内" : `${Math.round(p.dist)} 公里`}`)),
      p.bio ? h("p", { class: "sp-dt-bio" }, p.bio) : null,
      p.tags.length ? h("div", { class: "sp-dt-tags" }, p.tags.map((t) => h("span", null, t))) : null,
      ...p.prompts.map((x) => h("div", { class: "sp-dt-qa" }, h("small", null, x.q), h("div", null, x.a)))
    )
  );
}
function drag(c, done) {
  let start2 = null;
  let dx = 0;
  let dy = 0;
  c.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || e.target.closest(".sp-dt-info")) return;
    start2 = { x: e.clientX, y: e.clientY, id: e.pointerId };
    c.setPointerCapture(e.pointerId);
    c.classList.add("sp-dragging");
  });
  c.addEventListener("pointermove", (e) => {
    if (!start2 || e.pointerId !== start2.id) return;
    const k = c.getBoundingClientRect().width / c.offsetWidth || 1;
    dx = (e.clientX - start2.x) / k;
    dy = (e.clientY - start2.y) / k;
    c.style.transform = `translate(${dx}px, ${dy}px) rotate(${dx / 18}deg)`;
    c.style.setProperty("--yes", String(Math.max(0, Math.min(1, dx / 90))));
    c.style.setProperty("--no", String(Math.max(0, Math.min(1, -dx / 90))));
  });
  const end = (e) => {
    if (!start2 || e.pointerId !== start2.id) return;
    start2 = null;
    c.classList.remove("sp-dragging");
    if (dx > 100) return done("like");
    if (dx < -100) return done("pass");
    if (dy < -120) return done("super");
    c.style.transform = "";
    c.style.setProperty("--yes", "0");
    c.style.setProperty("--no", "0");
    dx = dy = 0;
  };
  c.addEventListener("pointerup", end);
  c.addEventListener("pointercancel", end);
}
function matchPop(phone, p, go2) {
  const me = phone.app.state?.dating?.me;
  const mask = h(
    "div",
    { class: "sp-dt-match" },
    h("b", null, "配对成功"),
    h("p", null, `你和「${p.nick}」互相喜欢`),
    h("div", { class: "sp-dt-match-faces" }, face(me?.nick ?? "我", 84, me?.photo), face(p.nick, 84)),
    h("button", { class: "sp-btn-primary", onclick: () => (mask.remove(), go2()) }, "打个招呼"),
    h("button", { class: "sp-btn-plain", onclick: () => mask.remove() }, "继续刷")
  );
  phone.activePane.el.append(mask);
}
function setupForm(phone, me, done) {
  const app = phone.app;
  let gender = me?.gender ?? "other";
  let want = me?.want ?? "all";
  let looking = me?.looking ?? LOOKING[0];
  let photo = me?.photo;
  const nick = h("input", { class: "sp-field", placeholder: "网名（不要用真名）", value: me?.nick ?? "" });
  const age = h("input", { class: "sp-field", type: "number", min: 18, max: 80, placeholder: "年龄（18 岁以上）", value: me ? String(me.age) : "" });
  const bio = h("textarea", { class: "sp-field", rows: 3, placeholder: "一句话介绍自己（可以不写）" });
  bio.value = me?.bio ?? "";
  const tags = h("input", { class: "sp-field", placeholder: "标签，用逗号分开：猫、摄影、夜跑", value: me?.tags.join("、") ?? "" });
  const chips = h("div", { class: "sp-dt-opts" });
  const photoBox = h("div", { class: "sp-dt-photo-pick" });
  const drawPhoto = () => photoBox.replaceChildren(face(nick.value || "我", 64, photo), h("button", { class: "sp-btn-plain", onclick: async () => {
    const id = await chooseImage(phone, "photo", "资料照片", photo);
    if (id !== null) photo = id || void 0, drawPhoto();
  } }, photo ? "换照片" : "加照片（可选）"));
  const drawChips = () => chips.replaceChildren(
    h("div", { class: "sp-label" }, "我是"),
    h("div", { class: "sp-shop-tos" }, ["female", "male", "other"].map((g) => h("button", { class: `sp-chip${gender === g ? " sp-on" : ""}`, onclick: () => (gender = g, drawChips()) }, g === "female" ? "女" : g === "male" ? "男" : "不说"))),
    h("div", { class: "sp-label" }, "想认识"),
    h("div", { class: "sp-shop-tos" }, ["all", "female", "male"].map((g) => h("button", { class: `sp-chip${want === g ? " sp-on" : ""}`, onclick: () => (want = g, drawChips()) }, g === "all" ? "不限" : g === "female" ? "女生" : "男生"))),
    h("div", { class: "sp-label" }, "想找"),
    h("div", { class: "sp-shop-tos" }, LOOKING.map((l) => h("button", { class: `sp-chip${looking === l ? " sp-on" : ""}`, onclick: () => (looking = l, drawChips()) }, l)))
  );
  drawChips();
  drawPhoto();
  const save = async () => {
    const n = nick.value.trim();
    const a = Math.round(Number(age.value));
    if (!n) return phone.toast("写个网名");
    if (!(a >= 18 && a <= 80)) return phone.toast("约会 App 只给 18 岁以上的人用");
    const s = app.state;
    if (s && Object.values(s.people).some((p) => p.name === n)) return phone.toast("这是匿名的，网名别用真名");
    await app.datingSet((d) => d.me = { nick: n.slice(0, 20), age: a, gender, want, looking, bio: bio.value.trim().slice(0, 200), tags: tags.value.split(/[,，、\s]+/).map((x) => x.trim()).filter(Boolean).slice(0, 8), ...photo ? { photo } : {} });
    phone.toast(me ? "已保存" : "建好了，去发现里看看");
    done();
  };
  const known = app.state?.dating?.known ?? false;
  return h(
    "div",
    { class: "sp-form sp-dt-setup" },
    ...nn(
      me ? null : h("div", { class: "sp-dt-hello" }, icon("flame", 34), h("b", null, "匿名约会"), h("p", null, "用网名和简介认识附近的人。没人知道你是谁，你也不知道对方是谁；只有你自己知道你在用这个 App，手机里的人物不会知道，除非你告诉 TA。")),
      photoBox,
      h("label", { class: "sp-label" }, "网名", nick),
      h("label", { class: "sp-label" }, "年龄", age),
      chips,
      h("label", { class: "sp-label" }, "简介", bio),
      h("label", { class: "sp-label" }, "标签", tags),
      h("button", { class: "sp-btn-primary", onclick: () => void save() }, me ? "保存资料" : "开始"),
      me ? h(
        "div",
        { class: "sp-dt-more" },
        h("label", { class: "sp-check-row" }, h("input", { type: "checkbox", class: "sp-check", checked: known, onchange: (e) => void app.datingSet((d) => d.known = e.target.checked) }), "熟人也可能在用（人物列表里的人可能用匿名资料出现，你看不出来，TA 也不知道是你）"),
        h("button", { class: "sp-cell sp-danger", onclick: async () => {
          if (!confirm("清空约会 App 的资料、卡片和聊天？")) return;
          await app.datingSet((d) => {
            delete d.me;
            d.profiles = [];
            d.matches = [];
          });
          done();
        } }, "清空约会记录")
      ) : null
    )
  );
}
function chatView2(id) {
  return (phone) => {
    const app = phone.app;
    const list = h("div", { class: "sp-app-body sp-dt-chat" });
    const input = h("textarea", { class: "sp-field sp-dt-input", rows: 1, placeholder: "发消息…" });
    const send = async () => {
      const t = input.value;
      if (!t.trim()) return;
      input.value = "";
      const r = await app.datingSend(id, t);
      if (!r.ok) phone.toast(r.reason);
    };
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        void send();
      }
    });
    const bar = h("div", { class: "sp-dt-bar" }, input, h("button", { class: "sp-call-send", "aria-label": "发送", onclick: () => void send() }, icon("send", 18)));
    const p0 = app.state?.dating?.profiles.find((x) => x.id === id);
    const menu = h("button", { class: "sp-nav-btn", "aria-label": "取消配对", title: "取消配对", onclick: async () => {
      if (!confirm("取消配对？之后就不能再聊了")) return;
      await app.datingSet((d) => {
        const m = d.matches.find((x) => x.id === id);
        if (m) m.ended = "me";
      });
    } }, icon("more"));
    const el2 = h("div", { class: "sp-app-screen sp-dt-chatscreen" }, nav(phone, p0?.nick ?? "聊天", menu), list, bar);
    let sig = "";
    const render = () => {
      const d = app.state?.dating;
      const m = d?.matches.find((x) => x.id === id);
      const p = d?.profiles.find((x) => x.id === id);
      if (!m || !p) return list.replaceChildren(h("div", { class: "sp-empty" }, "这个配对不在了"));
      const busy = app.datingBusy.has(id);
      const next = JSON.stringify([m.msgs.length, m.ended, busy]);
      if (next === sig) return;
      sig = next;
      if (m.msgs.length > m.read) void app.datingSet((dd) => {
        const mm = dd.matches.find((x) => x.id === id);
        if (mm) mm.read = mm.msgs.length;
      });
      bar.classList.toggle("sp-hidden", !!m.ended);
      list.replaceChildren(
        ...nn(
          h("div", { class: "sp-dt-chathead" }, face(p.nick, 64), h("b", null, `${p.nick} · ${p.age}`), h("small", null, p.bio || p.tags.join("、")), h("small", null, "你们都是匿名的。别急着给联系方式和地址。")),
          ...m.msgs.map((x) => h("div", { class: `sp-dt-msg sp-${x.who}` }, x.text)),
          busy ? h("div", { class: "sp-dt-msg sp-them sp-typing" }, "…") : null,
          m.ended ? h("div", { class: "sp-dt-ended" }, m.ended === "them" ? "对方取消了配对" : "你取消了配对") : null
        )
      );
      list.scrollTop = list.scrollHeight;
    };
    render();
    return { el: el2, update: render };
  };
}

// src/ui/games-app.ts
var KINDS = ["gomoku", "truth", "guess", "soup", "chain"];
var GLYPH = { gomoku: "grid", truth: "heart2", guess: "chat", soup: "search", chain: "link" };
function gamesApp(phone) {
  const pane = phone.creating;
  const app = phone.app;
  const body = h("div", { class: "sp-app-body sp-gm" });
  const el2 = h("div", { class: "sp-app-screen" }, nav(phone, "游戏"), body);
  const start2 = async (kind) => {
    const s = app.state;
    if (!s) return;
    const people = Object.values(s.people).filter((p) => s.contacts[p.id] && !p.status).map((p) => ({ id: p.id, name: s.contacts[p.id]?.remark || p.name }));
    if (!people.length) return phone.toast("还没有联系人");
    const who3 = await pickPerson(phone, `和谁玩${GAME_INFO[kind].name}？`, people);
    if (!who3) return;
    const init2 = kind === "gomoku" ? { board: emptyBoard(), level: levelFor(s.people[who3]), moves: 0 } : kind === "chain" ? { mode: "idiom", last: "" } : {};
    const r = await app.startGame(kind, who3, init2);
    if (!r.ok) return phone.toast(r.reason);
    pane.push(gameView(r.eventId));
  };
  const render = () => {
    const s = app.state;
    if (!s) return body.replaceChildren(h("div", { class: "sp-empty" }, "先在酒馆里打开一个聊天"));
    const going = (s.games ?? []).filter((g) => !g.over);
    const done = (s.games ?? []).filter((g) => g.over).slice(0, 8);
    body.replaceChildren(
      ...nn(
        going.length ? h("div", { class: "sp-section-title" }, "进行中") : null,
        ...going.map((g) => h("button", { class: "sp-gm-row", onclick: () => pane.push(gameView(g.id)) }, pav(s, g.with, 36), h("span", null, h("b", null, GAME_INFO[g.kind].name), h("small", null, `和 ${displayName(s, g.with)}`)), icon("chevron", 14))),
        h("div", { class: "sp-section-title" }, "开一局"),
        h(
          "div",
          { class: "sp-gm-grid" },
          KINDS.map((k) => h("button", { class: "sp-gm-card", onclick: () => void start2(k) }, h("span", { class: "sp-gm-ic" }, icon(GLYPH[k], 22)), h("b", null, GAME_INFO[k].name), h("small", null, GAME_INFO[k].desc)))
        ),
        done.length ? h("div", { class: "sp-section-title" }, "最近") : null,
        ...done.map((g) => h("div", { class: "sp-gm-row sp-gm-done" }, pav(s, g.with, 30), h("span", null, h("b", null, `${GAME_INFO[g.kind].name} · ${displayName(s, g.with)}`), h("small", null, (g.over ?? "").replaceAll("{{user}}", "你"))), h("button", { class: "sp-mini-btn", onclick: () => void app.deleteGame(g.id) }, "删除"))),
        h("p", { class: "sp-hint" }, "玩完的结果会告诉正文（例如“和 TA 下五子棋，TA 赢了”）。游戏里 TA 也会遵守人设，不会借游戏说出还没揭晓的事。")
      )
    );
  };
  render();
  return { el: el2, update: render };
}
function gameView(id) {
  return (phone) => {
    const app = phone.app;
    const g0 = app.state?.games?.find((g) => g.id === id);
    const title = h("div", { class: "sp-nav-title" }, g0 ? GAME_INFO[g0.kind].name : "游戏");
    const body = h("div", { class: "sp-app-body sp-gm-play" });
    const bar = h("div", { class: "sp-gm-bar" });
    const el2 = h("div", { class: "sp-app-screen" }, nav(phone, title), body, bar);
    let busy = false;
    const game = () => app.state?.games?.find((g) => g.id === id);
    const say = (who3, text) => app.gameUpdate(id, (g) => g.log.push({ who: who3, text: text.slice(0, 400) }));
    const ask = async (task, format, then) => {
      if (busy) return;
      busy = true;
      render();
      const j = await app.gameAsk(id, task, format);
      busy = false;
      if (typeof j === "string") {
        phone.toast(j);
        return render();
      }
      await then(j);
      render();
    };
    const input = h("input", { class: "sp-input", placeholder: "" });
    const sendBtn = h("button", { class: "sp-send", "aria-label": "发送" }, icon("send", 18));
    let onSend = null;
    const submit = () => {
      const t = input.value.trim();
      if (!t || !onSend || busy) return;
      input.value = "";
      onSend(t);
    };
    sendBtn.addEventListener("click", submit);
    input.addEventListener("keydown", (e) => e.key === "Enter" && !e.isComposing && e.keyCode !== 229 && submit());
    const logEl = (g) => {
      const s = app.state;
      return h(
        "div",
        { class: "sp-gm-log" },
        ...g.log.slice(-30).map((l) => h("div", { class: `sp-msg${l.who === "user" ? " sp-mine" : ""}` }, l.who === "user" ? null : pav(s, g.with, 28), h("div", { class: "sp-bubble" }, l.text))),
        busy ? h("div", { class: "sp-typing" }, `${displayName(s, g.with)} 正在想…`) : null
      );
    };
    const finish = (result, highlight = "") => void app.endGame(id, result, highlight).then((r) => phone.toast(r.ok ? "这局结束了，结果会告诉正文" : r.reason));
    const render = () => {
      const g = game();
      if (!g) return body.replaceChildren(h("div", { class: "sp-empty" }, "对局不存在"));
      const s = app.state;
      const name = displayName(s, g.with);
      const st = g.state;
      bar.replaceChildren();
      onSend = null;
      const actions = (...btns) => h("div", { class: "sp-gm-acts" }, btns.map(([l, f]) => h("button", { class: "sp-btn-small", disabled: busy || !!g.over, onclick: f }, l)));
      const withInput = (ph, fn) => {
        input.placeholder = ph;
        onSend = fn;
        bar.replaceChildren(h("div", { class: "sp-composer" }, input, sendBtn));
      };
      const overNote = g.over ? h("div", { class: "sp-gm-over" }, `结束：${g.over.replaceAll("{{user}}", "你")}`) : null;
      switch (g.kind) {
        case "gomoku": {
          const b = st.board;
          const lastAi = Number(st.lastAi ?? -1);
          const place = async (i) => {
            if (busy || g.over || b[i]) return;
            const nb = [...b];
            nb[i] = 1;
            const moves = Number(st.moves ?? 0) + 1;
            if (isWin(nb, i)) {
              await app.gameUpdate(id, (x) => Object.assign(x.state, { board: nb, moves }));
              finish(`{{user}} 赢了（${moves} 手）`);
              return ask("{{user}} 刚刚赢了这局五子棋。按你的性格说一句（服气、不服、想再来一局都可以）。", '{"say":"…"}', (j) => say("char", String(j.say ?? "")));
            }
            const ai = aiMove(nb, Number(st.level));
            nb[ai] = 2;
            await app.gameUpdate(id, (x) => Object.assign(x.state, { board: nb, moves, lastAi: ai }));
            if (isWin(nb, ai)) {
              finish(`${name} 赢了（${moves} 手）`);
              return ask("你刚刚赢了这局五子棋。按你的性格说一句。", '{"say":"…"}', (j) => say("char", String(j.say ?? "")));
            }
            if (nb.every((v) => v)) return finish("平局");
            if (moves % 6 === 0) void ask(`你们正在下五子棋，已经下了 ${moves} 手。按你的性格随口说一句（可以是对局面的感受，也可以是闲聊），不说也行就返回空字符串。`, '{"say":"…或空字符串"}', (j) => String(j.say ?? "").trim() ? say("char", String(j.say)) : void 0);
          };
          const cells = h(
            "div",
            { class: "sp-gm-board", style: { gridTemplateColumns: `repeat(${N}, 1fr)` } },
            b.map((v, i) => h("button", { class: `sp-gm-cell${v === 1 ? " sp-b" : v === 2 ? " sp-w" : ""}${i === lastAi ? " sp-last" : ""}`, "aria-label": `${Math.floor(i / N) + 1} 行 ${i % N + 1} 列`, onclick: () => void place(i) }))
          );
          body.replaceChildren(
            ...nn(
              h("div", { class: "sp-gm-info" }, h("span", null, "你执黑 ●"), h("span", null, `${name} 执白 ○`), h("span", null, `第 ${Number(st.moves ?? 0)} 手`)),
              cells,
              overNote,
              actions(["TA 认真下", () => void app.gameUpdate(id, (x) => x.state.level = 3)], ["TA 随便下", () => void app.gameUpdate(id, (x) => x.state.level = 1)], ["认输", () => finish(`{{user}} 认输，${name} 赢了`)]),
              logEl(g)
            )
          );
          if (!g.log.length && !busy && !st.greeted) {
            void app.gameUpdate(id, (x) => x.state.greeted = true);
            void ask("{{user}} 叫你下五子棋，刚开局。按你的性格说一句。", '{"say":"…"}', (j) => say("char", String(j.say ?? "")));
          }
          return;
        }
        case "truth": {
          const waiting = String(st.waiting ?? "");
          body.replaceChildren(
            ...nn(
              logEl(g),
              overNote,
              actions(
                ["问 TA 真心话", () => withInput("问 TA 一个真心话问题", (t) => void say("user", `【真心话】${t}`).then(() => ask(`{{user}} 问你真心话：“${t}”。按你的性格和你们现在的关系回答：可以认真答、半开玩笑、回避或反问，但不要说出剧情里还没揭晓的秘密。`, '{"say":"…"}', (j) => say("char", String(j.say ?? "")))))],
                ["给 TA 出大冒险", () => withInput("给 TA 出一个能在手机上完成的大冒险", (t) => void say("user", `【大冒险】${t}`).then(() => ask(`{{user}} 给你出了大冒险：“${t}”。如果能在手机上做（比如发一句话、改个签名），就按你的性格照做或讨价还价，用文字说你怎么做的；太过分的可以拒绝。`, '{"say":"…"}', (j) => say("char", String(j.say ?? "")))))],
                [
                  "轮到 TA 问我",
                  () => void ask("轮到你问{{user}}了。按你的性格和你们现在的关系，出一个真心话问题或一个能在手机上完成的大冒险，不要越界。", '{"type":"真心话 或 大冒险","say":"问题或大冒险的内容"}', async (j) => {
                    await say("char", `【${String(j.type ?? "真心话")}】${String(j.say ?? "")}`);
                    await app.gameUpdate(id, (x) => x.state.waiting = String(j.say ?? ""));
                  })
                ],
                ["结束", () => finish("玩了一会儿真心话大冒险", g.log.slice(-4).map((l) => l.text).join(" / "))]
              )
            )
          );
          if (waiting && !g.over)
            withInput(
              "回答 TA",
              (t) => void say("user", t).then(() => app.gameUpdate(id, (x) => x.state.waiting = "")).then(() => ask(`{{user}} 回答了你的问题（“${waiting}”）：“${t}”。按你的性格简短回应一句。`, '{"say":"…"}', (j) => say("char", String(j.say ?? ""))))
            );
          return;
        }
        case "guess": {
          const word = String(st.word ?? "");
          const mode = String(st.mode ?? "");
          body.replaceChildren(
            ...nn(
              logEl(g),
              overNote,
              mode === "ta" && word && !g.over ? h("div", { class: "sp-hint" }, `已经猜了 ${Number(st.tries ?? 0)} 次`) : null,
              actions(
                [
                  "TA 出题，我来猜",
                  () => void ask("你来出题：想一个你们俩都知道的普通词语（物品、地点、食物、动物、日常事物都行），用你的说话方式描述它，但不能说出这个词本身。", '{"word":"谜底词语","say":"你的描述"}', async (j) => {
                    await app.gameUpdate(id, (x) => Object.assign(x.state, { mode: "ta", word: String(j.word ?? ""), tries: 0 }));
                    await say("char", String(j.say ?? ""));
                  })
                ],
                ["我出题，TA 来猜", () => withInput("先写谜底（TA 看不到），再写描述，用“/”分开，例如：雨伞/下雨天出门要带的东西", (t) => {
                  const [w, ...rest] = t.split(/[/／]/);
                  const desc = rest.join("/").trim();
                  if (!w?.trim() || !desc) return phone.toast("格式：谜底/描述");
                  void app.gameUpdate(id, (x) => Object.assign(x.state, { mode: "me", word: w.trim() })).then(() => say("user", `【我出题】${desc}`)).then(() => ask(`{{user}} 出了题，描述是：“${desc}”。按你的性格猜一个词（可以边猜边吐槽）。`, '{"guess":"你猜的词","say":"…"}', async (j) => {
                    const gs = String(j.guess ?? "");
                    await say("char", `${String(j.say ?? "")}${gs ? `（猜：${gs}）` : ""}`);
                    if (gs && (gs.includes(w.trim()) || w.trim().includes(gs))) finish(`${name} 猜中了「${w.trim()}」`);
                  }));
                })],
                ...mode === "ta" && word && !g.over ? [["再给点提示", () => void ask(`你出的谜底是「${word}」，{{user}} 还没猜到。再给一个提示，不能说出谜底。`, '{"say":"提示"}', (j) => say("char", String(j.say ?? "")))], ["认输", () => (void say("char", `答案是：${word}`), finish(`{{user}} 没猜出「${word}」`))]] : []
              )
            )
          );
          if (mode === "ta" && word && !g.over)
            withInput("输入你猜的词", (t) => {
              const ok3 = t.includes(word) || word.includes(t) && t.length >= Math.max(2, word.length - 1);
              void say("user", t).then(() => app.gameUpdate(id, (x) => x.state.tries = Number(x.state.tries ?? 0) + 1)).then(async () => {
                if (ok3) {
                  finish(`{{user}} 猜中了「${word}」`);
                  return ask(`{{user}} 猜中了你的谜底「${word}」。按你的性格说一句。`, '{"say":"…"}', (j) => say("char", String(j.say ?? "")));
                }
                return Number(game()?.state.tries ?? 0) % 2 === 0 ? ask(`{{user}} 猜“${t}”，不对（谜底是「${word}」，不能说出来）。按你的性格回应一句，可以带点提示。`, '{"say":"…"}', (j) => say("char", String(j.say ?? ""))) : say("char", "不对哦");
              });
            });
          return;
        }
        case "soup": {
          const answer = String(st.answer ?? "");
          body.replaceChildren(
            ...nn(
              st.soup ? h("div", { class: "sp-gm-soup" }, h("b", null, "汤面"), h("p", null, String(st.soup))) : null,
              logEl(g),
              overNote,
              g.over && answer ? h("div", { class: "sp-gm-soup" }, h("b", null, "汤底"), h("p", null, answer)) : null,
              actions(
                ...!st.soup ? [
                  [
                    "请 TA 出一碗汤",
                    () => void ask("你来当海龟汤的出题人：编一个简短、离奇但逻辑自洽的小故事（汤面），以及它背后的真相（汤底）。不要恐怖血腥，也不要和你们的剧情扯上关系。", '{"soup":"汤面","answer":"汤底","say":"开场说一句"}', async (j) => {
                      await app.gameUpdate(id, (x) => Object.assign(x.state, { soup: String(j.soup ?? ""), answer: String(j.answer ?? "") }));
                      await say("char", String(j.say ?? "来，问吧，我只回答是或不是。"));
                    })
                  ]
                ] : [
                  ["揭晓汤底", () => finish("海龟汤没猜出来，看了汤底")],
                  ["我猜到了", () => withInput("说出你猜的真相", (t) => void say("user", `【我猜】${t}`).then(() => ask(`你出的汤底是：“${answer}”。{{user}} 猜：“${t}”。判断是否基本猜中，再按你的性格说一句。`, '{"correct":true,"say":"…"}', async (j) => {
                    await say("char", String(j.say ?? ""));
                    if (j.correct === true) finish("{{user}} 猜中了海龟汤");
                  })))]
                ]
              )
            )
          );
          if (st.soup && !g.over)
            withInput(
              "问一个能用“是 / 不是”回答的问题",
              (t) => void say("user", t).then(() => ask(`汤底是：“${answer}”（不能直接说出来）。{{user}} 问：“${t}”。只能回答 是 / 不是 / 无关 / 接近了 之一，可以按你的性格加半句话。`, '{"say":"是 / 不是 / 无关 / 接近了，可以加半句"}', (j) => say("char", String(j.say ?? ""))))
            );
          return;
        }
        case "chain": {
          const mode = String(st.mode ?? "idiom");
          const last = String(st.last ?? "");
          const key = String(st.key ?? "");
          body.replaceChildren(
            ...nn(
              h(
                "div",
                { class: "sp-gm-acts" },
                h("button", { class: `sp-chip${mode === "idiom" ? " sp-on" : ""}`, disabled: g.log.length > 0, onclick: () => void app.gameUpdate(id, (x) => x.state.mode = "idiom") }, "成语接龙"),
                h("button", { class: `sp-chip${mode === "poem" ? " sp-on" : ""}`, disabled: g.log.length > 0, onclick: () => void app.gameUpdate(id, (x) => Object.assign(x.state, { mode: "poem", key: x.state.key || "月" })) }, "飞花令"),
                mode === "poem" ? h("span", { class: "sp-hint" }, `令字：「${key || "月"}」`) : null
              ),
              logEl(g),
              overNote,
              actions(["我认输", () => finish(`${name} 赢了${mode === "idiom" ? "成语接龙" : "飞花令"}`)])
            )
          );
          if (!g.over)
            withInput(mode === "idiom" ? last ? `接「${last[last.length - 1]}」开头的成语` : "说一个成语开始" : `说一句含「${key || "月"}」字的诗`, (t) => {
              const bad = chainOk(mode, mode === "idiom" ? last || void 0 : void 0, t, key || "月");
              if (bad) return phone.toast(bad);
              void say("user", t).then(() => app.gameUpdate(id, (x) => x.state.last = t.trim())).then(
                () => ask(
                  mode === "idiom" ? `成语接龙，{{user}} 说了“${t}”。你接一个以「${t.trim().slice(-1)}」开头的四字成语（不要和前面重复）；实在接不上就认输。` : `飞花令，令字是「${key || "月"}」，{{user}} 说了“${t}”。你说一句含有「${key || "月"}」字的真实诗句（不要和前面重复）；想不出就认输。`,
                  '{"word":"你的成语或诗句；认输就留空","say":"按你的性格说半句话（可选）"}',
                  async (j) => {
                    const w = String(j.word ?? "").trim();
                    const bad2 = w ? chainOk(mode, mode === "idiom" ? t.trim() : void 0, w, key || "月") : "认输";
                    await say("char", `${w}${j.say ? `　${String(j.say)}` : ""}` || String(j.say ?? "我认输"));
                    if (bad2) return finish(`{{user}} 赢了${mode === "idiom" ? "成语接龙" : "飞花令"}`);
                    await app.gameUpdate(id, (x) => x.state.last = w);
                  }
                )
              );
            });
          return;
        }
      }
    };
    render();
    return { el: el2, update: render };
  };
}

// src/ui/tools-apps.ts
var fmtDate = (ms) => {
  const d = new Date(ms);
  return `${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};
function mark(text, q, max = 80) {
  const i = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
  if (i < 0) return [text.slice(0, max)];
  const start2 = Math.max(0, i - 20);
  const pre = (start2 ? "…" : "") + text.slice(start2, i);
  return [pre, h("mark", null, text.slice(i, i + q.length)), text.slice(i + q.length, i + q.length + max - pre.length)];
}
function notesApp(phone) {
  const pane = phone.creating;
  const wide = pane.width >= WIDE;
  let q = "";
  const filter = h("input", { class: "sp-field sp-nt-search", placeholder: "搜索备忘录", "aria-label": "搜索备忘录" });
  filter.addEventListener("input", () => (q = filter.value.trim(), render()));
  const list = h("div", { class: "sp-nt-list" });
  const detail = h("div", { class: "sp-detail" });
  const open = (id) => {
    if (wide) {
      phone.creating = pane;
      phone.embedding = true;
      try {
        detail.replaceChildren(noteEditor(id)(phone).el);
      } finally {
        phone.embedding = false;
      }
    } else pane.push(noteEditor(id));
  };
  const master = h(
    "div",
    { class: "sp-master" },
    nav(phone, "备忘录", h("button", { class: "sp-nav-btn", "aria-label": "新建备忘录", onclick: () => open() }, icon("edit"))),
    h("div", { class: "sp-app-body sp-nt" }, filter, list)
  );
  const el2 = h("div", { class: `sp-app-screen${wide ? " sp-two-col" : ""}` }, master, wide ? detail : null);
  if (wide) detail.append(h("div", { class: "sp-empty" }, "选一条备忘录，或点右上角新建"));
  const render = () => {
    const notes = [...phone.app.state?.notes ?? []].filter((n) => !q || `${n.title}
${n.text}`.toLowerCase().includes(q.toLowerCase())).sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updated - a.updated);
    list.replaceChildren(
      ...notes.length ? notes.map(
        (n) => h(
          "button",
          { class: "sp-nt-item", onclick: () => open(n.id) },
          h("b", null, n.pinned ? h("span", { class: "sp-nt-pin" }, icon("star", 12)) : null, n.title || n.text.split("\n")[0]?.slice(0, 30) || "无标题"),
          h("span", null, h("time", null, fmtDate(n.updated)), ` ${n.text.replace(/\s+/g, " ").slice(0, 60)}`)
        )
      ) : [h("div", { class: "sp-empty" }, q ? "没有找到" : "还没有备忘录。只有你自己看得到，分享了别人才知道。")]
    );
  };
  render();
  return { el: el2, update: render };
}
function noteEditor(id) {
  return (phone) => {
    const app = phone.app;
    const n = id ? app.state?.notes?.find((x) => x.id === id) : void 0;
    let noteId = n?.id;
    const title = h("input", { class: "sp-nt-title", placeholder: "标题", value: n?.title ?? "" });
    const text = h("textarea", { class: "sp-nt-text", placeholder: "写点什么…", value: n?.text ?? "" });
    const stamp = h("div", { class: "sp-nt-stamp" }, n ? `编辑于 ${fmtDate(n.updated)}` : "新备忘录");
    let timer;
    const save = async () => {
      clearTimeout(timer);
      if (!title.value.trim() && !text.value.trim()) return;
      const r = await app.saveNote({ ...noteId ? { id: noteId } : {}, title: title.value, text: text.value });
      if (r.ok) {
        noteId ??= r.eventId;
        stamp.textContent = `已保存 ${fmtDate(Date.now())}`;
      }
    };
    const later = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void save(), 600);
    };
    title.addEventListener("input", later);
    text.addEventListener("input", later);
    const more = h("button", { class: "sp-nav-btn", "aria-label": "更多" }, icon("more"));
    more.addEventListener("click", () => {
      const cur2 = noteId ? app.state?.notes?.find((x) => x.id === noteId) : void 0;
      popMenu(phone, phone.activePane, more, [
        { label: "分享给…", glyph: "share", run: () => void save().then(() => openShare(phone, { source: "note", title: title.value.trim() || "备忘录", desc: text.value.slice(0, 600) })) },
        ...cur2 ? [{ label: cur2.pinned ? "取消置顶" : "置顶", glyph: "star", run: () => void app.saveNote({ id: cur2.id, title: title.value, text: text.value, pinned: !cur2.pinned }) }] : [],
        { label: "收藏", glyph: "star", run: () => void app.addFav({ kind: "note", title: title.value.trim() || "备忘录", desc: text.value.slice(0, 1500), ...noteId ? { ref: noteId } : {} }).then((r) => phone.toast(r.ok ? "已收藏" : r.reason)) },
        ...noteId ? [{ label: "删除", glyph: "trash", danger: true, run: () => confirm("删除这条备忘录？") && void app.deleteNote(noteId).then(() => phone.backFn(phone.activePane)()) }] : []
      ]);
    });
    const el2 = h("div", { class: "sp-app-screen sp-nt-edit" }, nav(phone, "", more), h("div", { class: "sp-app-body" }, stamp, title, text));
    if (!n) setTimeout(() => title.focus(), 0);
    return { el: el2, destroy: () => void save() };
  };
}
var FAV_LABEL = {
  msg: ["聊天", "chat"],
  link: ["链接", "link"],
  moment: ["朋友圈", "moments"],
  square: ["广场", "square"],
  shop: ["商品", "bag"],
  book: ["书摘", "book"],
  photo: ["照片", "photo"],
  note: ["备忘录", "note"]
};
function favsApp(phone) {
  const pane = phone.creating;
  let kind = "all";
  const body = h("div", { class: "sp-app-body sp-fav" });
  const el2 = h("div", { class: "sp-app-screen" }, nav(phone, "收藏"), body);
  let marks = [];
  const loadMarks = () => void listBooks().then((bs) => {
    marks = bs.flatMap((b) => b.marks.map((m) => ({ book: b.id, title: b.title, ch: b.chapters[m.ch] ?? "", text: m.text, at: m.at }))).sort((x, y) => y.at - x.at);
    render();
  }).catch(() => {
  });
  const render = () => {
    const all = phone.app.state?.favs ?? [];
    const kinds = [...new Set(all.map((f) => f.kind))];
    const list = all.filter((f) => kind === "all" || f.kind === kind);
    body.replaceChildren(
      ...nn(
        kinds.length > 1 || marks.length ? h(
          "div",
          { class: "sp-shop-cats" },
          h("button", { class: `sp-chip${kind === "all" ? " sp-on" : ""}`, onclick: () => (kind = "all", render()) }, "全部"),
          kinds.map((k) => h("button", { class: `sp-chip${kind === k ? " sp-on" : ""}`, onclick: () => (kind = k, render()) }, FAV_LABEL[k][0])),
          marks.length ? h("button", { class: `sp-chip${kind === "marks" ? " sp-on" : ""}`, onclick: () => (kind = "marks", render()) }, `书摘 · ${marks.length}`) : null
        ) : null,
        ...kind === "marks" ? marks.map((m) => h("button", { class: "sp-fav-item", onclick: () => pane.push(bookView(m.book)) }, h("div", { class: "sp-fav-text" }, m.text), h("div", { class: "sp-fav-meta" }, icon("book", 13), h("span", null, `《${m.title}》${m.ch ? ` · ${m.ch}` : ""}`.slice(0, 40)), h("time", null, fmtDate(m.at))))) : list.length ? list.map(
          (f) => h(
            "button",
            { class: "sp-fav-item", onclick: () => pane.push(favView(f.id)) },
            h("div", { class: "sp-fav-text" }, f.desc || f.title),
            h("div", { class: "sp-fav-meta" }, icon(FAV_LABEL[f.kind][1], 13), h("span", null, [f.from, f.title].filter(Boolean).join(" · ").slice(0, 40)), h("time", null, fmtDate(f.at)))
          )
        ) : [h("div", { class: "sp-empty" }, "还没有收藏。聊天消息长按、朋友圈、广场帖子、商品、小说里选中文字，都可以收藏；阅读里划的线会出现在“书摘”。")]
      )
    );
  };
  render();
  loadMarks();
  return { el: el2, update: render };
}
function favView(id) {
  return (phone) => {
    const back = phone.backFn(phone.creating);
    const body = h("div", { class: "sp-app-body sp-form sp-fav-detail" });
    const el2 = h("div", { class: "sp-app-screen" }, nav(phone, "收藏"), body);
    const render = () => {
      const f = phone.app.state?.favs?.find((x) => x.id === id);
      if (!f) return body.replaceChildren(h("div", { class: "sp-empty" }, "已删除"));
      const s = phone.app.state;
      const src = f.kind === "msg" || f.kind === "link" || f.kind === "photo" && f.ref?.startsWith("ev_") ? s.events.find((e) => e.id === f.ref) : void 0;
      body.replaceChildren(
        ...nn(
          h("div", { class: "sp-fav-meta" }, icon(FAV_LABEL[f.kind][1], 14), h("span", null, `${FAV_LABEL[f.kind][0]} · ${f.title}`), h("time", null, fmtDate(f.at))),
          f.image ? h("div", { class: "sp-ph-big", dataset: { asset: f.image } }) : null,
          h("p", { class: "sp-share-text" }, f.desc),
          src ? h("button", { class: "sp-btn-plain", onclick: () => openConversation(phone, src.payload.group ? String(src.payload.group) : src.actor === "user" ? String(src.payload.to) : src.actor, !!src.payload.group) }, "回到聊天") : null,
          h("button", { class: "sp-btn-primary", onclick: () => openShare(phone, { source: f.kind === "book" ? "book" : "fav", title: f.title, desc: f.desc, ...f.from ? { author: f.from } : {} }) }, "分享给…"),
          h("button", { class: "sp-cell sp-danger", onclick: () => confirm("取消收藏？") && void phone.app.removeFav(f.id).then(() => back()) }, "取消收藏")
        )
      );
      for (const b of body.querySelectorAll("[data-asset]")) void imageUrl(b.dataset.asset).then((u) => u && (b.style.backgroundImage = `url("${u}")`));
    };
    render();
    return { el: el2, update: render };
  };
}
function collectPhotos(phone, assets) {
  const a = phone.app.state;
  const out = assets.map((x) => ({ key: x.id, desc: x.name, from: "我", where: "我的照片", asset: x }));
  if (!a) return out;
  const chat = phone.app.chat();
  const tl = timeline(a, chat);
  const who3 = (id) => id === "user" ? "我" : displayName(a, id);
  for (const e of a.events) {
    if (!isEventEffective(a, e, chat) || a.deletedEvents.includes(e.id)) continue;
    if ((e.type === "dm.send" || e.type === "group.send") && e.payload.kind === "image") {
      const key = e.payload.group ? String(e.payload.group) : e.actor === "user" ? String(e.payload.to) : e.actor;
      out.push({ key: e.id, desc: String(e.payload.text ?? ""), from: who3(e.actor), where: e.payload.group ? "群聊" : "聊天", at: tl.at.get(e.id), event: e, open: () => openConversation(phone, key, !!e.payload.group) });
    }
  }
  for (const m of momentStates(a, chat)) if (m.image) out.push({ key: m.id, desc: m.image, from: who3(m.actor), where: "朋友圈", at: tl.at.get(m.id), open: () => openMoments(phone) });
  for (const p of squareState(a, chat).posts.values()) if (p.image && (p.author === "user" || squareState(a, chat).accounts.get(p.author)?.person)) out.push({ key: p.id, desc: p.image, from: p.author === "user" ? "我" : squareState(a, chat).accounts.get(p.author)?.name ?? "", where: "广场", at: tl.at.get(p.id), open: () => phone.activePane.push(postView(p.id)) });
  return out;
}
function photosApp(phone) {
  const pane = phone.creating;
  let tab = "全部";
  const body = h("div", { class: "sp-app-body sp-ph" });
  const upload = async () => {
    const ids = await uploadAssets(phone, "photo", true);
    if (ids.length) phone.toast(`已存入 ${ids.length} 张`);
    void render();
  };
  const el2 = h("div", { class: "sp-app-screen" }, nav(phone, "相册", h("button", { class: "sp-nav-btn", "aria-label": "添加照片", title: "添加照片", onclick: () => void upload() }, icon("plus"))), body);
  const render = async () => {
    const assets = await listImages("photo").catch(() => []);
    const all = collectPhotos(phone, assets);
    const tabs = ["全部", ...new Set(all.map((p) => p.where))];
    const list = all.filter((p) => tab === "全部" || p.where === tab);
    body.replaceChildren(
      h("div", { class: "sp-shop-cats" }, tabs.map((t) => h("button", { class: `sp-chip${tab === t ? " sp-on" : ""}`, onclick: () => (tab = t, void render()) }, t))),
      list.length ? h(
        "div",
        { class: "sp-ph-grid" },
        list.map((p) => {
          const tile = h("button", { class: "sp-ph-tile", title: p.desc, onclick: () => pane.push(photoView(p)) }, p.asset ? null : h("span", null, p.desc));
          if (p.asset) void imageUrl(p.asset.id).then((u) => u && (tile.style.backgroundImage = `url("${u}")`));
          else tile.style.background = `linear-gradient(150deg, color-mix(in srgb, ${avatarColor(p.desc)} 35%, #fff), color-mix(in srgb, ${avatarColor(p.from)} 55%, #fff))`;
          return tile;
        })
      ) : h("div", { class: "sp-empty" }, "还没有照片。聊天、朋友圈里的图片会自动出现在这里，也可以点右上角加自己的照片。头像、壁纸、表情这些装扮用的图片在 设置 → 数据与存储 → 素材库。")
    );
  };
  void render();
  return { el: el2, update: () => void render() };
}
function photoView(p) {
  return (phone) => {
    const back = phone.backFn(phone.creating);
    const big = h("div", { class: "sp-ph-big" }, p.asset ? null : h("span", null, p.desc));
    if (p.asset) void imageUrl(p.asset.id).then((u) => u && (big.style.backgroundImage = `url("${u}")`));
    else big.style.background = `linear-gradient(150deg, color-mix(in srgb, ${avatarColor(p.desc)} 35%, #fff), color-mix(in srgb, ${avatarColor(p.from)} 55%, #fff))`;
    const descEl = h("p", { class: "sp-share-text" }, p.desc);
    const now2 = phone.app.state ? timeline(phone.app.state, phone.app.chat()).now.minutes : 0;
    const share = async () => {
      let desc = p.desc;
      if (p.asset) {
        const v = await sheet(phone, "描述这张照片", [{ label: "TA 会看到这段描述（看不到图片本身）", value: p.desc, multiline: true }], "分享");
        if (!v) return;
        desc = (v[0] ?? "").trim() || p.desc;
        if (desc !== p.asset.name) await updateImage(p.asset.id, { name: desc.slice(0, 60) });
      }
      openShare(phone, { source: "photo", title: "照片", desc });
    };
    const el2 = h(
      "div",
      { class: "sp-app-screen" },
      nav(phone, p.where),
      h(
        "div",
        { class: "sp-app-body sp-form" },
        big,
        h("div", { class: "sp-fav-meta" }, h("span", null, `${p.from} · ${p.where}`), p.at !== void 0 ? h("time", null, chatTimeLabel(p.at, now2)) : null),
        descEl,
        h("button", { class: "sp-btn-primary", onclick: () => void share() }, "分享给…"),
        h("button", { class: "sp-btn-plain", onclick: () => void phone.app.addFav({ kind: "photo", title: `${p.from}的照片`, desc: p.desc, from: p.from, ...p.asset ? { image: p.asset.id, ref: p.asset.id } : { ref: p.key } }).then((r) => phone.toast(r.ok ? "已收藏" : r.reason)) }, "收藏"),
        p.open ? h("button", { class: "sp-btn-plain", onclick: () => p.open() }, "查看原处") : null,
        p.asset ? h(
          "button",
          {
            class: "sp-cell sp-danger",
            onclick: async () => {
              if (!confirm("从相册删除这张照片？（素材库里也会删除）")) return;
              await deleteImage(p.asset.id);
              back();
            }
          },
          "删除照片"
        ) : null
      )
    );
    return { el: el2 };
  };
}
function searchApp(phone) {
  const pane = phone.creating;
  const input = h("input", { class: "sp-shop-search-in", placeholder: "搜索联系人、聊天、动态、商品、信件、通话、备忘录…", "aria-label": "搜索" });
  const body = h("div", { class: "sp-app-body sp-srch" });
  const el2 = h("div", { class: "sp-app-screen" }, nav(phone, "搜索"), h("div", { class: "sp-srch-bar" }, h("div", { class: "sp-shop-search" }, icon("search", 16), input)), body);
  let timer;
  input.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => void render(), 200);
  });
  const group = (title, rows) => rows.length ? h("section", { class: "sp-srch-group" }, h("div", { class: "sp-section-title" }, `${title}（${rows.length}）`), h("div", { class: "sp-set-group" }, rows.slice(0, 20))) : null;
  const row = (title, sub, run, glyph) => h("button", { class: "sp-srch-row", onclick: run }, h("span", { class: "sp-srch-ic" }, icon(glyph, 16)), h("span", { class: "sp-srch-main" }, h("b", null, title), h("small", null, ...sub)));
  const render = async () => {
    const q = input.value.trim();
    const a = phone.app.state;
    if (!q || !a) return body.replaceChildren(h("div", { class: "sp-empty" }, q ? "先在酒馆里打开一个聊天" : "输入关键词，一次搜索这个聊天里手机上的所有内容"));
    const chat = phone.app.chat();
    const has = (t) => !!t && t.toLowerCase().includes(q.toLowerCase());
    const who3 = (id) => id === "user" ? "我" : displayName(a, id);
    const people = Object.values(a.people).filter((p) => has(p.name) || p.aliases.some(has) || has(a.contacts[p.id]?.remark) || has(p.summary));
    const msgs = a.events.filter((e) => (e.type === "dm.send" || e.type === "group.send") && isEventEffective(a, e, chat) && !a.deletedEvents.includes(e.id) && (has(String(e.payload.text ?? "")) || has(e.payload.share?.desc))).reverse();
    const moments = momentStates(a, chat).filter((m) => has(m.text) || has(m.image) || m.comments.some((c) => has(c.text)));
    const sq = squareState(a, chat);
    const posts = [...sq.posts.values()].filter((p) => has(p.text) || has(p.trans)).reverse();
    const shop = shopState(a, chat);
    const items = [...shop.items.values()].filter((i) => has(i.name) || has(i.desc));
    const orders = shop.orders.filter((o) => o.lines.some((l) => has(l.name)));
    const cal = calendarItems(a, chat).filter((c) => has(c.title) || has(c.note) || has(c.place));
    const notes = (a.notes ?? []).filter((n) => has(n.title) || has(n.text));
    const favs = (a.favs ?? []).filter((f) => has(f.title) || has(f.desc));
    const mails = mailState(a, chat).mails.filter((m) => has(m.subject) || has(m.body) || has(m.translation) || has(m.ext?.name) || has(m.ext?.addr));
    const calls = callState(a, chat).calls.filter((c) => c.lines.some((l) => has(l.text)) || has(c.voicemail?.text) || has(c.summary));
    const books = (await listBooks().catch(() => [])).filter((b) => has(b.title) || has(b.author));
    const groups = nn(
      group("联系人", people.map((p) => row(a.contacts[p.id]?.remark || p.name, mark(p.summary, q), () => phone.personViewFactory && pane.push(phone.personViewFactory(p.id)), "person"))),
      group(
        "聊天记录",
        msgs.map((e) => {
          const key = e.payload.group ? String(e.payload.group) : e.actor === "user" ? String(e.payload.to) : e.actor;
          const text = String(e.payload.text ?? "") + (e.payload.share?.desc ?? "");
          return row(`${who3(e.actor)}${e.payload.group ? "（群聊）" : ""}`, mark(text, q), () => openConversation(phone, key, !!e.payload.group), "chat");
        })
      ),
      group("朋友圈", moments.map((m) => row(who3(m.actor), mark(`${m.text} ${m.image ?? ""}`, q), () => openMoments(phone), "moments"))),
      group("广场", posts.map((p) => row(p.author === "user" ? "我" : sq.accounts.get(p.author)?.name ?? "", mark(`${p.text} ${p.trans ?? ""}`, q), () => pane.push(postView(p.id)), "square"))),
      group("商品", items.map((i) => row(i.name, mark(i.desc || i.shop, q), () => pane.push(itemView(i.id)), "bag"))),
      group("订单", orders.map((o) => row(o.lines.map((l) => l.name).join("、"), [o.to === "user" ? "自己买的" : `送给 ${who3(o.to)}`], () => pane.push(orderView(o.id)), "box"))),
      group("日程", cal.map((c) => row(c.title, [c.date, c.place ? ` @${c.place}` : ""], () => pane.push(calendarView), "calendar"))),
      group("备忘录", notes.map((n) => row(n.title || "无标题", mark(n.text, q), () => pane.push(noteEditor(n.id)), "note"))),
      group("收藏", favs.map((f) => row(f.title, mark(f.desc, q), () => pane.push(favView(f.id)), "star"))),
      group("信件", mails.map((m) => row(m.subject || "（无主题）", [`${mailPartyName(m, "from", who3, "我")} → ${mailPartyName(m, "to", who3, "我")}：`, ...mark(m.translation ?? m.body, q)], () => pane.push(readView(m.id)), "mail"))),
      group("通话", calls.map((c) => row(who3(c.with), mark([c.summary, c.voicemail?.text, ...c.lines.map((l) => l.text)].filter(Boolean).join(" / "), q), () => pane.push(callDetailView(c.id)), "phone"))),
      group("书架", books.map((b) => row(b.title, [b.author || `${b.chapters.length} 章`], () => pane.push(bookView(b.id)), "book")))
    );
    body.replaceChildren(...groups.length ? groups : [h("div", { class: "sp-empty" }, `没有找到「${q}」`)]);
  };
  void render();
  setTimeout(() => input.focus(), 0);
  return { el: el2, update: () => void render() };
}

// src/ui/apps.ts
var APPS = [
  { id: "phone", name: "电话", glyph: "phone", colors: ["#6cf08a", "#22b84f"], root: () => callsApp, dock: true },
  { id: "messages", name: "消息", glyph: "chat", colors: ["#5ee07a", "#1fb34f"], root: () => messagesApp("chats"), dock: true },
  { id: "square", name: "广场", glyph: "square", colors: ["#5c6bff", "#2f2fb3"], root: () => squareApp, dock: true },
  { id: "shop", name: "商店", glyph: "bag", colors: ["#ff9a8b", "#ff5e62"], root: () => shopApp, dock: true },
  { id: "settings", name: "设置", glyph: "gear", colors: ["#c4c9d0", "#7d858f"], root: () => settingsView, dock: true },
  { id: "wallet", name: "钱包", glyph: "wallet", colors: ["#3a3a3c", "#111"], root: () => walletView },
  { id: "calendar", name: "日历", glyph: "calendar", colors: ["#ffffff", "#ececec"], root: () => calendarView },
  { id: "weather", name: "天气", glyph: "weather", colors: ["#7ec8ff", "#3d8bfd"], root: () => weatherView },
  { id: "reader", name: "阅读", glyph: "book", colors: ["#f6d7a7", "#c98b4b"], root: () => readerApp },
  { id: "photos", name: "相册", glyph: "photo", colors: ["#ffd36e", "#ff9f43"], root: () => photosApp },
  { id: "favorites", name: "收藏", glyph: "star", colors: ["#ffb86c", "#f7743b"], root: () => favsApp },
  { id: "notes", name: "备忘录", glyph: "note", colors: ["#fff3a0", "#ffd43b"], root: () => notesApp },
  { id: "search", name: "搜索", glyph: "search", colors: ["#9aa5b1", "#5f6b78"], root: () => searchApp },
  { id: "mail", name: "信件", glyph: "mail", colors: ["#8ec5ff", "#4a8fe7"], root: () => mailApp },
  { id: "games", name: "游戏", glyph: "smile", colors: ["#b18cff", "#7a5cff"], root: () => gamesApp },
  { id: "music", name: "音乐", glyph: "music", colors: ["#ff6b81", "#e8364f"], root: () => musicApp },
  { id: "dating", name: "约会", glyph: "flame", colors: ["#ff8a5c", "#ff3d6e"], root: () => datingApp, optional: "dating" }
];
var homeCfg = () => void 0;
function useHomeSettings(get) {
  homeCfg = get;
}
var customOf = (id) => homeCfg()?.custom?.[id] ?? {};
var appName = (a) => customOf(a.id).name || a.name;
function appIconEl(a, size = 28) {
  const c = customOf(a.id);
  const glyph = c.glyph && c.glyph in ICONS ? c.glyph : a.glyph;
  const svg = icon(glyph, size);
  svg.setAttribute("stroke-width", "1.5");
  const el2 = h("span", { class: `sp-app-icon${c.c1 || c.image ? " sp-app-custom" : ""}`, dataset: { app: a.id }, style: { "--ic-a": c.c1 || a.colors[0], "--ic-b": c.c2 || c.c1 || a.colors[1], ...c.c1 ? { "--ic-fg": c.fg || "#ffffff" } : {} } }, svg);
  if (c.image)
    void imageUrl(c.image).then((u) => {
      if (!u) return;
      el2.style.backgroundImage = `url("${u}")`;
      el2.classList.add("sp-app-img");
    });
  return el2;
}
function appMeta(id) {
  const a = APPS.find((x) => x.id === id);
  return a ? { id, name: appName(a), iconEl: () => appIconEl(a, 24) } : void 0;
}
function homeLayout(dating) {
  const cfg = homeCfg();
  const hidden = new Set(cfg?.hidden ?? []);
  const apps = APPS.filter((a) => (!a.optional || a.optional === "dating" && dating) && !hidden.has(a.id));
  const byId = new Map(apps.map((a) => [a.id, a]));
  const dockIds = cfg?.dock?.length ? cfg.dock.filter((id) => byId.has(id)).slice(0, 5) : apps.filter((a) => a.dock).map((a) => a.id);
  const rest = apps.filter((a) => !dockIds.includes(a.id));
  const order = cfg?.grid ?? [];
  rest.sort((x, y) => (order.indexOf(x.id) + 1 || 999) - (order.indexOf(y.id) + 1 || 999));
  return { dock: dockIds.map((id) => byId.get(id)), grid: rest };
}
function allApps() {
  return APPS.map((a) => ({ id: a.id, name: appName(a), defaultName: a.name, glyph: a.glyph }));
}
function appRoot(id) {
  const a = APPS.find((x) => x.id === id);
  if (!a) return void 0;
  return a.root ? a.root() : comingSoonView(a);
}
function comingSoonView(a) {
  return (phone) => {
    const pane = phone.creating;
    const el2 = h(
      "div",
      { class: "sp-app-screen" },
      h("header", { class: "sp-nav" }, phone.backButton(pane), h("div", { class: "sp-nav-title" }, a.name), h("div", { class: "sp-nav-right" })),
      h(
        "div",
        { class: "sp-app-body sp-soon" },
        appIconEl(a, 40),
        h("div", { class: "sp-soon-title" }, `${a.name} · 建设中`),
        h("div", { class: "sp-soon-stage" }, `计划在${a.stage ?? "后续版本"}完成`),
        h("p", { class: "sp-soon-plan" }, a.plan ?? "")
      )
    );
    return { el: el2 };
  };
}
function homeView(phone) {
  const pane = phone.creating;
  const badges = [];
  const appIcon = (a, dock2) => {
    const badge = h("span", { class: "sp-app-badge sp-hidden" });
    if (a.id === "messages" || a.id === "square" || a.id === "mail" || a.id === "phone" || a.id === "dating") badges.push(badge);
    badge.dataset.for = a.id;
    const iconEl = appIconEl(a);
    iconEl.append(badge);
    if (!a.root) iconEl.append(h("span", { class: "sp-app-wip", title: "建设中" }));
    return h(
      "button",
      { class: `sp-app${a.root ? "" : " sp-app-soon"}`, dataset: { app: a.id }, onclick: () => clickApp(a), oncontextmenu: (e) => (e.preventDefault(), setEditing(true)), "aria-label": a.root ? appName(a) : `${appName(a)}（建设中）` },
      iconEl,
      dock2 ? null : h("span", { class: "sp-app-name" }, appName(a))
    );
  };
  const notice = h("div", { class: "sp-home-notice" });
  const guide = h("div", { class: "sp-guide sp-hidden" });
  const renderGuide = () => {
    const s = phone.app.state;
    const set = phone.settings;
    if (!s || set.guideDone) return guide.classList.add("sp-hidden");
    const steps = [
      { done: Object.keys(s.contacts).length > 0, label: "导入人物", hint: "消息 → 通讯录 → 从角色卡和世界书导入", go: () => phone.openApp("messages", appRoot("messages")) },
      { done: storyNow(s, phone.app.chat()).source !== "real", label: "设好剧情时间", hint: "有 MVU 或状态栏会自动读；没有就手动设一次", go: () => phone.openDetail(phone.openApp("settings", settingsView), settingsPage("time")) },
      { done: set.guideReply, label: "选回复方式", hint: "对方自动回、手动让 TA 回，还是跟正文一起回", go: () => {
        set.guideReply = true;
        saveSettings();
        phone.openApp("messages", appRoot("messages")).push(chatSettingsView);
      } }
    ];
    if (steps.every((x) => x.done)) {
      set.guideDone = true;
      saveSettings();
      return guide.classList.add("sp-hidden");
    }
    guide.classList.remove("sp-hidden");
    guide.replaceChildren(
      h("div", { class: "sp-guide-top" }, h("b", null, "开始使用"), h("button", { class: "sp-guide-x", onclick: () => (set.guideDone = true, saveSettings(), renderGuide()) }, "不再显示")),
      ...steps.map((x, i) => h("button", { class: `sp-guide-step${x.done ? " sp-done" : ""}`, onclick: x.go }, h("span", { class: "sp-guide-n" }, x.done ? icon("check", 12) : String(i + 1)), h("span", null, h("b", null, x.label), h("small", null, x.hint))))
    );
  };
  const grid2 = h("div", { class: "sp-grid" });
  const dock = h("div", { class: "sp-dock" });
  let sig = "";
  let editing = false;
  const renderIcons = (force = false) => {
    const next = JSON.stringify([phone.settings.datingApp, phone.settings.home]);
    if (!force && next === sig) return;
    sig = next;
    badges.length = 0;
    const lay = homeLayout(phone.settings.datingApp);
    grid2.replaceChildren(...lay.grid.map((a) => appIcon(a, false)));
    dock.replaceChildren(...lay.dock.map((a) => appIcon(a, true)));
  };
  const doneBtn = h("button", { class: "sp-home-done", onclick: () => setEditing(false) }, "完成");
  const setEditing = (v) => {
    editing = v;
    el2.classList.toggle("sp-editing", v);
    renderGuide();
  };
  const saveOrder = () => {
    const ids = (box) => [...box.querySelectorAll(".sp-app")].map((b) => b.dataset.app);
    const home = phone.settings.home;
    home.grid = ids(grid2);
    home.dock = ids(dock);
    saveSettings();
    renderIcons(true);
    phone.app.emit();
  };
  let drag2 = null;
  let justDragged = false;
  let lastSwap = 0;
  const scaleOf = () => {
    const r = el2.getBoundingClientRect();
    return el2.offsetWidth ? r.width / el2.offsetWidth : 1;
  };
  const begin = (b, e) => {
    const r = b.getBoundingClientRect();
    drag2 = { el: b, x: e.clientX, y: e.clientY, moved: false, id: e.pointerId, ox: e.clientX - r.left, oy: e.clientY - r.top };
  };
  const placeGhost = (e) => {
    if (!drag2?.ghost) return;
    const k = scaleOf();
    const hr = el2.getBoundingClientRect();
    drag2.ghost.style.left = `${(e.clientX - drag2.ox - hr.left) / k}px`;
    drag2.ghost.style.top = `${(e.clientY - drag2.oy - hr.top) / k}px`;
  };
  const onDown = (e) => {
    const b = e.target.closest(".sp-app");
    if (!b || e.button !== 0 || !el2.contains(b)) return;
    if (!editing) {
      let fired = false;
      const t = setTimeout(() => {
        fired = true;
        setEditing(true);
        justDragged = true;
        begin(b, e);
        cleanup();
      }, 450);
      const cleanup = () => (window.removeEventListener("pointerup", cancel), window.removeEventListener("pointermove", move));
      const cancel = () => (fired || clearTimeout(t), cleanup());
      const move = (m) => Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) > 8 && cancel();
      window.addEventListener("pointerup", cancel);
      window.addEventListener("pointermove", move);
      return;
    }
    begin(b, e);
  };
  const onMove = (e) => {
    if (!drag2 || e.pointerId !== drag2.id) return;
    if (!drag2.moved && Math.hypot(e.clientX - drag2.x, e.clientY - drag2.y) < 6) return;
    if (!drag2.moved) {
      drag2.moved = true;
      drag2.el.classList.add("sp-dragging");
      const g = drag2.el.cloneNode(true);
      g.classList.remove("sp-dragging");
      g.classList.add("sp-app-ghost");
      g.removeAttribute("data-app");
      g.style.width = `${drag2.el.offsetWidth}px`;
      el2.append(g);
      drag2.ghost = g;
      try {
        el2.setPointerCapture(e.pointerId);
      } catch {
      }
    }
    e.preventDefault();
    placeGhost(e);
    const main = el2.querySelector(".sp-home-main");
    if (main) {
      const r = main.getBoundingClientRect();
      if (e.clientY > r.bottom - 36 && e.clientY < r.bottom + 10) main.scrollTop += 10;
      else if (e.clientY < r.top + 36 && e.clientY > r.top - 10) main.scrollTop -= 10;
    }
    const under = document.elementFromPoint(e.clientX, e.clientY);
    const target = under?.closest(".sp-app[data-app]");
    const zone = under?.closest(".sp-dock, .sp-grid");
    const now2 = Date.now();
    if (target && target !== drag2.el && el2.contains(target)) {
      if (now2 - lastSwap < 120) return;
      const r = target.getBoundingClientRect();
      const after = target.parentElement === drag2.el.parentElement && target.compareDocumentPosition(drag2.el) & Node.DOCUMENT_POSITION_PRECEDING ? e.clientX > r.left + r.width * 0.3 : e.clientX > r.left + r.width * 0.7;
      const ref = after ? target.nextSibling : target;
      if (ref !== drag2.el && drag2.el.nextSibling !== ref) {
        target.parentElement.insertBefore(drag2.el, ref);
        lastSwap = now2;
      }
    } else if (zone && el2.contains(zone) && !target && drag2.el.parentElement !== zone) {
      zone.append(drag2.el);
      lastSwap = now2;
    }
    while (dock.querySelectorAll(".sp-app").length > 5) {
      const extra = [...dock.querySelectorAll(".sp-app")].find((x) => x !== drag2.el);
      grid2.prepend(extra);
    }
  };
  const onUp = (e) => {
    if (!drag2 || e.pointerId !== drag2.id) return;
    const moved = drag2.moved;
    drag2.el.classList.remove("sp-dragging");
    drag2.ghost?.remove();
    try {
      if (el2.hasPointerCapture(e.pointerId)) el2.releasePointerCapture(e.pointerId);
    } catch {
    }
    drag2 = null;
    if (moved) {
      justDragged = true;
      saveOrder();
      setTimeout(() => justDragged = false, 0);
    }
  };
  const clickApp = (a) => {
    if (justDragged) {
      justDragged = false;
      return;
    }
    if (editing) return void pane.push(appEditView(a.id));
    phone.openApp(a.id, appRoot(a.id));
  };
  const widgets = h("div", { class: "sp-widgets" });
  const wide = pane.width >= WIDE;
  const el2 = h("div", { class: `sp-home${wide ? " sp-home-wide" : ""}` }, notice, guide, doneBtn, h("div", { class: "sp-home-main" }, widgets, grid2), dock);
  el2.addEventListener("pointerdown", onDown);
  el2.addEventListener("pointermove", onMove);
  el2.addEventListener("pointerup", onUp);
  el2.addEventListener("pointercancel", onUp);
  let readSig = "";
  const renderWidgets = () => {
    const app = phone.app;
    const s = app.state;
    const now2 = s ? storyNow(s, app.chat()) : { minutes: realMinutes(), source: "real" };
    const p = parts(now2.minutes);
    const w = s && now2.source !== "real" ? weatherOn(now2.place ?? "", now2.minutes, now2.weather) : null;
    const l = lunarOf(now2.minutes);
    const soon = s ? upcoming(s, app.chat(), now2.minutes, 7, { real: phone.settings.festivals }).slice(0, wide ? 4 : 2) : [];
    const clock = h(
      "button",
      { class: "sp-widget sp-w-clock", onclick: () => phone.openApp("weather", appRoot("weather")) },
      h("div", { class: "sp-w-time" }, timeStr(p)),
      h("div", { class: "sp-w-date" }, now2.label || `${p.m}月${p.d}日 ${WEEKDAYS[p.wd]}`),
      l && !now2.label ? h("div", { class: "sp-w-sub" }, `农历${l.month}${l.day}`) : null,
      w ? h("div", { class: "sp-w-weather" }, icon(weatherGlyph(String(w.cond)), 15), `${now2.place ? `${now2.place} ` : ""}${w.cond} ${w.lo}°~${w.hi}°`) : h("div", { class: "sp-w-sub" }, now2.source === "real" ? "还不知道剧情时间" : "")
    );
    const cal = h(
      "button",
      { class: "sp-widget sp-w-cal", onclick: () => phone.openApp("calendar", appRoot("calendar")) },
      h("div", { class: "sp-w-title" }, icon("calendar", 14), "接下来"),
      ...soon.length ? soon.map((u) => h("div", { class: "sp-w-item" }, h("b", null, u.inDays === 0 ? "今天" : u.inDays === 1 ? "明天" : `${u.inDays}天后`), h("span", null, u.item.title))) : [h("div", { class: "sp-w-sub" }, "这周没有安排")]
    );
    const read = h("button", { class: "sp-widget sp-w-read sp-hidden", onclick: () => phone.openApp("reader", appRoot("reader")) });
    const t = player.current;
    const song = t ? h(
      "button",
      { class: "sp-widget sp-w-music", onclick: () => phone.openApp("music", appRoot("music")) },
      h("div", { class: "sp-w-title" }, icon("music", 14), player.together && s ? `和 ${displayName(s, player.together)} 一起听` : "正在播放"),
      h("div", { class: "sp-w-book" }, t.title),
      h("div", { class: "sp-w-sub" }, t.artist || t.platform || ""),
      t.kind === "file" ? h("span", { class: "sp-w-play", role: "button", "aria-label": player.audio.paused ? "播放" : "暂停", onclick: (e) => (e.stopPropagation(), player.toggle()) }, icon(player.audio.paused ? "play" : "pause", 16)) : null
    ) : null;
    widgets.classList.toggle("sp-has-music", !!song);
    widgets.replaceChildren(...nn(clock, song, cal, read));
    void listBooks().then((books) => {
      const b = books.find((x) => x.opened);
      const sig2 = b ? `${b.id}|${b.progress.ch}` : "";
      readSig = sig2;
      if (!b) return;
      const pct2 = Math.min(100, Math.round((b.progress.ch + b.progress.ratio) / Math.max(1, b.chapters.length) * 100));
      read.replaceChildren(h("div", { class: "sp-w-title" }, icon("book", 14), "继续阅读"), h("div", { class: "sp-w-book" }, b.title), h("div", { class: "sp-w-sub" }, `${b.chapters[b.progress.ch] ?? ""} · ${pct2}%`), h("div", { class: "sp-w-bar" }, h("i", { style: { width: `${pct2}%` } })));
      read.classList.remove("sp-hidden");
    }).catch(() => {
    });
    void readSig;
  };
  const update = () => {
    renderIcons();
    renderWidgets();
    renderGuide();
    const app = phone.app;
    const s = app.state;
    const unread = s ? totalUnread(s, app.chat()) : 0;
    let sqUnseen = 0;
    if (s?.sqMe?.name) {
      const st = squareState(s, app.chat());
      sqUnseen = st.notices.filter((n) => n.seq > (s.sqMe?.seenSeq ?? 0) && !s.sqMe?.muted?.includes(n.actor) && !s.sqMe?.blocked?.includes(n.actor)).length;
    }
    let mailNew = 0;
    if (s) {
      const read = new Set(s.mailRead ?? []);
      mailNew = mailState(s, app.chat()).mails.filter((m) => m.to === "user" && m.delivered && !read.has(m.id)).length;
    }
    for (const b of badges) {
      const n = b.dataset.for === "square" ? sqUnseen : b.dataset.for === "mail" ? mailNew : b.dataset.for === "phone" ? s ? app.missedCalls() : 0 : b.dataset.for === "dating" ? s?.dating?.matches.filter((m) => m.msgs.length > m.read && !m.ended).length ?? 0 : unread;
      b.textContent = n ? String(Math.min(99, n)) : "";
      b.classList.toggle("sp-hidden", !n);
    }
    const msg = app.loadError ? `存档无法读取：${app.loadError}` : !s ? "先在酒馆里打开一个聊天" : "";
    notice.textContent = msg;
    notice.className = msg ? "sp-home-notice" : "sp-hidden";
  };
  update();
  let musicSig = "";
  const offMusic = onMusic(() => {
    const sig2 = `${player.current?.id ?? ""}|${player.audio.paused}|${player.together ?? ""}`;
    if (sig2 !== musicSig) musicSig = sig2, renderWidgets();
  });
  return {
    el: el2,
    update,
    destroy: offMusic,
    // 状态栏文字颜色跟壁纸深浅走
    get dark() {
      return phone.settings.theme.family === "noir" || phone.settings.theme.dark;
    }
  };
}
function cellRow(glyph, text, onclick, extra) {
  return h("button", { class: "sp-cell sp-cell-row", onclick }, h("span", { class: "sp-cell-ic" }, icon(glyph, 18)), h("span", { class: "sp-cell-text" }, text), extra ?? null, h("span", { class: "sp-chev" }, icon("chevron", 15)));
}
var TABS3 = [
  { id: "chats", name: "消息", glyph: "chat" },
  { id: "contacts", name: "通讯录", glyph: "person" },
  { id: "discover", name: "发现", glyph: "moments" },
  { id: "me", name: "我", glyph: "me" }
];
function messagesApp(initial) {
  return (phone) => {
    const pane = phone.creating;
    const wide = pane.width >= WIDE;
    let tab = initial;
    let detail = null;
    const body = h("div", { class: "sp-master-body" });
    const title = h("div", { class: "sp-nav-title" });
    const right = h("div", { class: "sp-nav-right" });
    const tabs = h("nav", { class: "sp-tabbar" });
    const large = h("h1", { class: "sp-large-title" });
    const master = h(
      "div",
      { class: "sp-master" },
      h("header", { class: "sp-nav sp-nav-plain" }, h("button", { class: "sp-nav-btn", "aria-label": "返回主屏幕", title: "回到主屏幕（App 留在后台）", onclick: () => pane.pop() }, icon("back")), title, right),
      h("div", { class: "sp-app-body sp-master-scroll" }, large, body),
      tabs
    );
    const detailHost = h("div", { class: "sp-detail" }, h("div", { class: "sp-empty" }, "选择一个会话"));
    const el2 = h("div", { class: `sp-app-screen${wide ? " sp-two-col" : ""}` }, master, wide ? detailHost : null);
    const showDetail = (factory) => {
      detail?.destroy?.();
      phone.creating = pane;
      phone.embedding = true;
      phone.embedClose = () => {
        detail?.destroy?.();
        detail = null;
        detailHost.replaceChildren(h("div", { class: "sp-empty" }, "选择一个会话"));
        render();
      };
      try {
        detail = factory(phone);
        detail.factory ??= factory;
      } finally {
        phone.embedding = false;
        phone.embedClose = null;
      }
      detailHost.replaceChildren(detail.el);
      render();
    };
    const open = (factory) => wide ? showDetail(factory) : pane.push(factory);
    const render = () => {
      const app = phone.app;
      const s = app.state;
      const selected = detail?.personId;
      large.textContent = TABS3.find((x) => x.id === tab).name;
      title.textContent = "";
      right.replaceChildren();
      tabs.replaceChildren(
        ...TABS3.map(
          (t) => h(
            "button",
            { class: `sp-tab${t.id === tab ? " sp-on" : ""}`, onclick: () => (tab = t.id, render()) },
            icon(t.glyph, 22),
            h("span", null, t.name)
          )
        )
      );
      if (!s) {
        body.replaceChildren(h("div", { class: "sp-empty" }, app.loadError ? `存档无法读取：${app.loadError}` : "先在酒馆里打开一个聊天"));
        return;
      }
      if (tab === "chats") {
        right.append(
          h(
            "button",
            {
              class: "sp-nav-btn",
              title: "刷新：让联系人按剧情决定是否发来新消息（会调用一次模型）",
              "aria-label": "刷新",
              onclick: () => {
                const wait = app.refreshWait();
                if (wait > 0) return phone.toast(`刷新冷却中，${Math.ceil(wait / 1e3)} 秒后再试`);
                void app.refresh();
              }
            },
            icon("refresh")
          ),
          h("button", { class: "sp-nav-btn", title: "发起群聊", "aria-label": "发起群聊", onclick: () => open(createGroupView) }, icon("plus"))
        );
        const list = convList(s, app.chat());
        body.replaceChildren(
          list.length ? h(
            "ul",
            { class: "sp-list" },
            list.map(
              (c) => h(
                "li",
                null,
                h(
                  "button",
                  { class: `sp-row${selected === c.key ? " sp-selected" : ""}`, onclick: () => open(c.group ? groupChatView(c.key) : chatView3(c.key)) },
                  c.group ? groupAvatar(c.group.members.map((m) => s.people[m]?.name ?? "?")) : pav(s, c.key, 46),
                  h(
                    "div",
                    { class: "sp-row-main" },
                    h("div", { class: "sp-row-top" }, h("span", { class: "sp-row-name" }, c.title), c.pinned ? h("span", { class: "sp-pin" }, "置顶") : null, c.group && !c.group.userIn ? h("span", { class: "sp-tag-warn" }, "已退出") : null),
                    h(
                      "div",
                      { class: "sp-row-sub" },
                      app.typing.has(c.key) ? "正在输入…" : c.last ? `${c.last.mine ? "我：" : c.group && c.last.actor !== "user" && c.last.kind !== "system" ? `${displayName(s, c.last.actor)}：` : ""}${c.last.text}` : ""
                    )
                  ),
                  c.unread ? h("span", { class: "sp-unread" }, String(c.unread)) : null
                )
              )
            )
          ) : h("div", { class: "sp-empty" }, "还没有会话。去通讯录找个人聊聊吧。")
        );
      } else if (tab === "contacts") {
        right.append(h("button", { class: "sp-nav-btn", "aria-label": "添加联系人", onclick: () => open(addContactView) }, icon("plus")));
        const contactRow = (p, sub, extra) => h(
          "li",
          null,
          h(
            "button",
            {
              class: `sp-row${selected === p.id ? " sp-selected" : ""}`,
              onclick: () => open(personView(p.id)),
              oncontextmenu: (e) => {
                e.preventDefault();
                popMenu(phone, pane, e.currentTarget, [
                  { label: "资料", glyph: "person", run: () => open(personView(p.id)) },
                  ...s.contacts[p.id] ? [{ label: "删联系人", glyph: "minus", run: () => void removePerson(phone, p.id, "contact") }] : [],
                  { label: "彻底删除", glyph: "trash", danger: true, run: () => void removePerson(phone, p.id, "all") }
                ]);
              }
            },
            pav(s, p.id, 44),
            h("div", { class: "sp-row-main" }, h("div", { class: "sp-row-top" }, h("span", { class: "sp-row-name" }, displayName(s, p.id)), extra ?? null), h("div", { class: "sp-row-sub" }, sub))
          )
        );
        const sortByName = (a, b) => displayName(s, a.id).localeCompare(displayName(s, b.id), "zh");
        const contacts = Object.values(s.people).filter((p) => s.contacts[p.id]).sort(sortByName);
        const others = Object.values(s.people).filter((p) => !s.contacts[p.id]).sort(sortByName);
        const incoming = friendRequests(s, app.chat()).filter((r) => r.status === "pending" && r.to === "user").length;
        body.replaceChildren(
          ...nn(
            h(
              "div",
              { class: "sp-cells sp-grouped" },
              cellRow("userplus", "新的朋友", () => open(friendRequestsView), incoming ? h("span", { class: "sp-unread" }, String(incoming)) : null),
              cellRow("import", "从角色卡和世界书导入", () => open(importView)),
              cellRow("sparkle", "生成新人物", () => open(generateView))
            ),
            contacts.length ? h("ul", { class: "sp-list" }, contacts.map((p) => contactRow(p, p.signature || p.summary, s.contacts[p.id]?.blocked ? h("span", { class: "sp-tag-warn" }, "已拉黑") : null))) : h("div", { class: "sp-empty" }, "通讯录是空的。可以从角色卡和世界书导入人物，或生成新人物。"),
            others.length ? h(
              "div",
              null,
              h("div", { class: "sp-section-title sp-pad" }, "其他人物（还不是联系人）"),
              h("ul", { class: "sp-list" }, others.map((p) => contactRow(p, p.status ? `${p.status === "dead" ? "已故" : "失踪"} · ${p.summary}` : p.source === "story" ? `剧情中出现 · ${p.summary}` : p.summary)))
            ) : null
          )
        );
      } else if (tab === "discover") {
        const fresh = newMomentsCount(s, app.chat());
        body.replaceChildren(
          h("div", { class: "sp-cells sp-grouped" }, cellRow("moments", "朋友圈", () => pane.push(momentsView), fresh ? h("span", { class: "sp-dot" }) : null)),
          h("div", { class: "sp-cells sp-grouped" }, cellRow("shake", "摇一摇", () => open(shakeView)))
        );
      } else {
        const w = walletState(s, app.chat());
        const me = s.me ?? {};
        body.replaceChildren(
          h(
            "button",
            { class: "sp-me sp-me-row", onclick: () => open(meView) },
            pav(s, "user", 64),
            h("div", { class: "sp-me-text" }, h("div", { class: "sp-me-name" }, me.nickname || names().user), h("div", { class: "sp-row-sub" }, me.signature || "设置头像、签名和朋友圈封面")),
            h("span", { class: "sp-chev" }, icon("chevron", 16))
          ),
          h("div", { class: "sp-cells sp-grouped" }, cellRow("wallet", "服务 · 钱包", () => void phone.openApp("wallet", walletView), h("span", { class: "sp-cell-val" }, w.initialized ? formatMoney(w.balance, w.currency) : "未设置"))),
          h("div", { class: "sp-cells sp-grouped" }, cellRow("palette", "消息设置", () => open(chatSettingsView), h("span", { class: "sp-cell-val" }, "背景 · 气泡 · 表情")))
        );
      }
    };
    render();
    return {
      el: el2,
      update: () => {
        render();
        detail?.update?.();
      },
      destroy: () => detail?.destroy?.(),
      get personId() {
        return detail?.personId;
      },
      get detailFactory() {
        return detail?.factory;
      },
      ...wide ? { showDetail } : {}
    };
  };
}
function addModeSeg(init2, onChange) {
  let mode = init2;
  const seg = h("div", { class: "sp-seg", role: "radiogroup" });
  const render = () => seg.replaceChildren(
    ...[
      ["contact", "加为联系人"],
      ["known", "只存资料"]
    ].map(([v, label]) => h("button", { class: `sp-seg-btn${mode === v ? " sp-on" : ""}`, role: "radio", "aria-checked": String(mode === v), onclick: () => (mode = v, onChange(v), render()) }, label))
  );
  render();
  return seg;
}
function draftList(drafts, picks, editable, only) {
  return h(
    "ul",
    { class: "sp-list sp-rounded sp-drafts" },
    (only ?? drafts.map((_, i) => i)).map((i) => {
      const d = drafts[i];
      const check = h("input", { type: "checkbox", class: "sp-check", checked: picks.has(i), "aria-label": `选择 ${d.name}` });
      check.addEventListener("change", () => check.checked ? picks.add(i) : picks.delete(i));
      const main = editable ? h(
        "div",
        { class: "sp-row-main sp-draft-edit" },
        h("input", { class: "sp-field sp-field-sm", value: d.name, "aria-label": "名字", oninput: (e) => d.name = e.target.value }),
        h("textarea", { class: "sp-field sp-field-sm", rows: 2, value: d.summary, "aria-label": "人物设定", oninput: (e) => d.summary = e.target.value }),
        h("input", { class: "sp-field sp-field-sm", value: d.speechStyle, placeholder: "说话习惯", "aria-label": "说话习惯", oninput: (e) => d.speechStyle = e.target.value })
      ) : h(
        "div",
        { class: "sp-row-main" },
        h("div", { class: "sp-row-name" }, d.name),
        h("div", { class: "sp-row-sub sp-wrap" }, d.summary || "（资料里没有更多介绍）"),
        d.relation ? h("div", { class: "sp-draft-rel" }, `与你：${d.relation}`) : null,
        d.note ? h("div", { class: "sp-draft-note" }, d.note) : null
      );
      return h("li", null, h("label", { class: "sp-row sp-row-top-align" }, check, avatar(d.name || "?", 40), main));
    })
  );
}
function importControls(phone, getDrafts, picks, source, done) {
  let mode = "contact";
  const btn = h("button", { class: "sp-btn-primary" }, "添加所选");
  btn.addEventListener("click", async () => {
    const list = getDrafts().filter((_, i) => picks.has(i)).filter((d) => d.name.trim());
    if (!list.length) return phone.toast("先勾选要添加的人");
    btn.disabled = true;
    const r = await phone.app.importPeople(list, source, mode === "contact");
    btn.disabled = false;
    phone.toast(r.ok ? `已添加 ${list.length} 人` : r.reason);
    if (r.ok) done();
  });
  return [h("div", { class: "sp-section-title" }, "添加方式"), addModeSeg(mode, (v) => mode = v), btn];
}
function importView(phone) {
  const pane = phone.creating;
  const back = phone.backFn(pane);
  const app = phone.app;
  const body = h("div", { class: "sp-app-body sp-form" });
  const el2 = h("div", { class: "sp-app-screen" }, h("header", { class: "sp-nav" }, phone.backButton(pane), h("div", { class: "sp-nav-title" }, "导入人物"), h("div", { class: "sp-nav-right" })), body);
  let drafts = [];
  const picks = /* @__PURE__ */ new Set();
  const run = async () => {
    body.replaceChildren(h("div", { class: "sp-loading" }, h("span", { class: "sp-spinner" }), "正在阅读角色卡和世界书…"));
    const r = await app.extractCharacters();
    if (typeof r === "string") {
      body.replaceChildren(h("div", { class: "sp-empty" }, r), h("button", { class: "sp-btn-primary", onclick: () => void run() }, "重试"));
      return;
    }
    drafts = r.list;
    picks.clear();
    const idx = drafts.map((_, i) => i);
    const known = idx.filter((i) => !drafts[i].status && drafts[i].knows !== "no" && drafts[i].knows !== "unclear");
    const strangers = idx.filter((i) => !drafts[i].status && (drafts[i].knows === "no" || drafts[i].knows === "unclear"));
    const gone = idx.filter((i) => !!drafts[i].status);
    for (const i of known) picks.add(i);
    const goneBox = h("div", { class: "sp-hidden" }, gone.length ? draftList(drafts, picks, false, gone) : null);
    body.replaceChildren(
      ...nn(
        h("p", { class: "sp-hint" }, `从角色卡${r.books ? `和 ${r.books} 本世界书` : ""}里找到 ${drafts.length} 位人物。已经在通讯录里的不会重复列出。`),
        !drafts.length ? h("div", { class: "sp-empty" }, "没有找到新的具体人物。可以手动创建，或用“生成新人物”。") : null,
        known.length ? h("div", { class: "sp-section-title" }, `你认识的人（${known.length}）`) : null,
        known.length ? draftList(drafts, picks, false, known) : null,
        strangers.length ? h("div", { class: "sp-section-title" }, `可能还不认识你（${strangers.length}）`) : null,
        strangers.length ? h("p", { class: "sp-hint" }, "例如角色的家人、只在设定里出现的人。勾选后只存为人物资料，不进通讯录；想认识可以之后在资料卡里发好友申请。") : null,
        strangers.length ? draftList(drafts, picks, false, strangers) : null,
        gone.length ? h(
          "button",
          {
            class: "sp-btn-plain sp-block",
            onclick: (e) => {
              goneBox.classList.toggle("sp-hidden");
              e.currentTarget.textContent = goneBox.classList.contains("sp-hidden") ? `显示已故 / 失踪的人物（${gone.length}）` : "隐藏已故 / 失踪的人物";
            }
          },
          `显示已故 / 失踪的人物（${gone.length}）`
        ) : null,
        gone.length ? goneBox : null,
        gone.length ? h("p", { class: "sp-hint" }, "已故或失踪的人只能存为资料，不会进通讯录，也不会给你发消息。") : null,
        ...drafts.length ? importControls(phone, () => drafts, picks, "worldbook", back) : [],
        h("button", { class: "sp-btn-plain sp-block", onclick: () => void run() }, "重新读取")
      )
    );
  };
  body.replaceChildren(
    h("p", { class: "sp-hint" }, "会读取当前角色卡（群聊时为所有成员）、角色绑定的世界书和聊天世界书，让模型从中找出具体人物的名字和设定，你勾选后再添加。会调用一次模型。"),
    h("button", { class: "sp-btn-primary", onclick: () => void run() }, "开始读取")
  );
  return { el: el2 };
}
function generateView(phone) {
  const pane = phone.creating;
  const back = phone.backFn(pane);
  const app = phone.app;
  const hint = h("textarea", { class: "sp-field", rows: 3, placeholder: "想要什么样的人？例如：同社团的学妹，活泼，有点粘人；或者：楼下便利店的夜班店员" });
  let count = 1;
  const seg = h("div", { class: "sp-seg" });
  const renderSeg = () => seg.replaceChildren(...[1, 3, 5].map((n) => h("button", { class: `sp-seg-btn${count === n ? " sp-on" : ""}`, onclick: () => (count = n, renderSeg()) }, `${n} 人`)));
  renderSeg();
  const results = h("div");
  let drafts = [];
  const picks = /* @__PURE__ */ new Set();
  const gen = h("button", { class: "sp-btn-primary" }, "生成");
  gen.addEventListener("click", async () => {
    gen.disabled = true;
    gen.textContent = "生成中…";
    const r = await app.generatePeople(hint.value, count);
    gen.disabled = false;
    gen.textContent = "重新生成";
    if (typeof r === "string") return phone.toast(r);
    drafts = r;
    picks.clear();
    drafts.forEach((_, i) => picks.add(i));
    results.replaceChildren(h("div", { class: "sp-section-title" }, "生成结果（可以直接修改）"), draftList(drafts, picks, true), ...importControls(phone, () => drafts, picks, "generated", back));
  });
  const el2 = h(
    "div",
    { class: "sp-app-screen" },
    h("header", { class: "sp-nav" }, phone.backButton(pane), h("div", { class: "sp-nav-title" }, "生成新人物"), h("div", { class: "sp-nav-right" })),
    h(
      "div",
      { class: "sp-app-body sp-form" },
      h("div", { class: "sp-section-title" }, "描述"),
      hint,
      h("div", { class: "sp-section-title" }, "数量"),
      seg,
      gen,
      h("p", { class: "sp-hint" }, "按当前世界观生成，不会编造和你的共同经历。也可以点右上角 + 完全手动创建。"),
      results
    )
  );
  return { el: el2 };
}
function shakeView(phone) {
  const pane = phone.creating;
  const app = phone.app;
  const result = h("div", { class: "sp-shake-result" });
  const phoneIc = h("div", { class: "sp-shake-ic" }, icon("shake", 64));
  const btn = h("button", { class: "sp-btn-primary sp-shake-btn" }, "摇一摇");
  let found = null;
  const shake = async () => {
    btn.disabled = true;
    result.replaceChildren(h("div", { class: "sp-loading" }, h("span", { class: "sp-spinner" }), "正在搜寻同一时刻摇晃手机的人…"));
    phoneIc.classList.remove("sp-shaking");
    void phoneIc.offsetWidth;
    phoneIc.classList.add("sp-shaking");
    const r = await app.shake();
    btn.disabled = false;
    btn.textContent = "再摇一次";
    if (typeof r === "string") return result.replaceChildren(h("div", { class: "sp-empty" }, r));
    found = r;
    result.replaceChildren(
      h(
        "div",
        { class: "sp-shake-card" },
        avatar(r.name, 52),
        h("div", { class: "sp-row-main" }, h("div", { class: "sp-row-top" }, h("span", { class: "sp-row-name" }, r.name), r.distance ? h("span", { class: "sp-shake-dist" }, r.distance) : null), h("div", { class: "sp-row-sub sp-wrap" }, r.signature || r.summary))
      ),
      h("p", { class: "sp-hint" }, r.summary),
      h(
        "button",
        {
          class: "sp-btn-primary",
          onclick: async () => {
            if (!found) return;
            const v = await sheet(phone, `向 ${found.name} 打招呼`, [{ label: "打招呼的话", placeholder: "你好，刚刚也在摇手机吗？" }], "发送");
            if (!v) return;
            const c = await app.createPerson({ name: found.name, summary: found.summary, speechStyle: found.speechStyle, signature: found.signature, source: "generated", addContact: false });
            if (!c.ok) return phone.toast(c.reason);
            const q = await app.sendFriendRequest(c.eventId, v[0] || "你好");
            phone.toast(q.ok ? "已打招呼，等对方通过" : q.reason);
            found = null;
            result.replaceChildren();
          }
        },
        "打招呼"
      )
    );
  };
  btn.addEventListener("click", () => void shake());
  const el2 = h(
    "div",
    { class: "sp-app-screen sp-shake" },
    h("header", { class: "sp-nav" }, phone.backButton(pane), h("div", { class: "sp-nav-title" }, "摇一摇"), h("div", { class: "sp-nav-right" })),
    h("div", { class: "sp-app-body sp-form sp-shake-body" }, phoneIc, btn, result, h("p", { class: "sp-hint sp-center" }, "会按当前场景找一个附近的陌生人，调用一次模型。打招呼后对方会按人设决定是否通过。"))
  );
  return { el: el2 };
}
function addContactView(phone) {
  const pane = phone.creating;
  const back = phone.backFn(pane);
  const app = phone.app;
  const name = h("input", { class: "sp-field", placeholder: "姓名或称呼（必填）", maxlength: 40 });
  const summary = h("textarea", { class: "sp-field", rows: 3, placeholder: "一句人物设定，例如：大学室友，嘴硬心软，学医" });
  const style = h("textarea", { class: "sp-field", rows: 2, placeholder: "说话习惯（可选），例如：短句、冷幽默、少表情" });
  const remark = h("input", { class: "sp-field", placeholder: "备注名（可选）", maxlength: 40 });
  const greeting = h("input", { class: "sp-field", placeholder: "申请附言（可选），例如：我是今天坐你旁边的", maxlength: 60 });
  let mode = "direct";
  const modeSeg = h("div", { class: "sp-seg", role: "radiogroup", "aria-label": "添加方式" });
  const renderSeg = () => modeSeg.replaceChildren(
    ...[
      ["direct", "直接添加（已经认识）"],
      ["request", "发送好友申请"]
    ].map(
      ([v, label]) => h("button", { class: `sp-seg-btn${mode === v ? " sp-on" : ""}`, role: "radio", "aria-checked": String(mode === v), onclick: () => (mode = v, renderSeg(), greeting.classList.toggle("sp-hidden", mode !== "request")) }, label)
    )
  );
  renderSeg();
  greeting.classList.add("sp-hidden");
  const aiBtn = h("button", { class: "sp-mini-btn", title: "根据已填的名字或一句设定，让 AI 补全人物资料（会调用一次模型）" }, "AI 补全");
  aiBtn.addEventListener("click", async () => {
    const seed = [name.value.trim(), summary.value.trim()].filter(Boolean).join("，");
    if (!seed) return phone.toast("先写个名字或一句设定");
    aiBtn.disabled = true;
    aiBtn.textContent = "补全中…";
    const r = await app.completePerson(seed);
    aiBtn.disabled = false;
    aiBtn.textContent = "AI 补全";
    if (typeof r === "string") return phone.toast(r);
    if (!name.value.trim()) name.value = r.name;
    summary.value = r.summary || summary.value;
    if (!style.value.trim()) style.value = r.speechStyle;
    phone.toast("已补全，可以再修改");
  });
  const submitNew = async () => {
    if (!name.value.trim()) return phone.toast("请填写姓名");
    const base2 = { name: name.value, summary: summary.value, ...style.value.trim() ? { speechStyle: style.value } : {}, ...remark.value.trim() ? { remark: remark.value } : {} };
    if (mode === "direct") {
      const r2 = await app.createPerson({ ...base2, addContact: true });
      phone.toast(r2.ok ? "已添加" : r2.reason);
      if (r2.ok) back();
      return;
    }
    const r = await app.createPerson({ ...base2, addContact: false });
    if (!r.ok) return phone.toast(r.reason);
    const q = await app.sendFriendRequest(r.eventId, greeting.value);
    phone.toast(q.ok ? "好友申请已发送" : q.reason);
    if (q.ok) back();
  };
  const el2 = h(
    "div",
    { class: "sp-app-screen" },
    h("header", { class: "sp-nav" }, phone.backButton(pane), h("div", { class: "sp-nav-title" }, "创建人物"), h("div", { class: "sp-nav-right" })),
    h(
      "div",
      { class: "sp-app-body sp-form" },
      h("div", { class: "sp-cells sp-grouped sp-flush" }, cellRow("import", "从角色卡和世界书导入", () => pane.push(importView)), cellRow("sparkle", "生成新人物", () => pane.push(generateView))),
      h("div", { class: "sp-section-title sp-row-between" }, h("span", null, "手动创建"), aiBtn),
      name,
      summary,
      style,
      remark,
      h("div", { class: "sp-section-title" }, "添加方式"),
      modeSeg,
      greeting,
      h("p", { class: "sp-hint" }, "可以只写名字或一句设定，点“AI 补全”生成资料后再改。不清楚的关系和经历留空，插件不会自动编成既定事实。"),
      h("button", { class: "sp-btn-primary", onclick: () => void submitNew() }, "创建")
    )
  );
  return { el: el2 };
}
function friendRequestsView(phone) {
  const app = phone.app;
  const body = h("div", { class: "sp-app-body sp-form" });
  const el2 = h("div", { class: "sp-app-screen" }, h("header", { class: "sp-nav" }, phone.backButton(phone.creating), h("div", { class: "sp-nav-title" }, "新的朋友"), h("div", { class: "sp-nav-right" })), body);
  const render = () => {
    const s = app.state;
    if (!s) return;
    const list = friendRequests(s, app.chat());
    body.replaceChildren(
      list.length ? h(
        "ul",
        { class: "sp-list sp-rounded sp-mt" },
        list.map((r) => {
          const other = r.from === "user" ? r.to : r.from;
          const p = s.people[other];
          const status = r.status === "accepted" ? h("span", { class: "sp-req-done" }, "已添加") : r.status === "declined" ? h("span", { class: "sp-req-done" }, r.from === "user" ? "未通过" : "已忽略") : r.from === "user" ? h("span", { class: "sp-req-done" }, "等待验证") : h(
            "span",
            { class: "sp-req-actions" },
            h("button", { class: "sp-mini-btn", onclick: async () => (phone.toast((await app.respondFriendRequest(r.eventId, false)).ok ? "已忽略" : "操作失败"), render()) }, "忽略"),
            h("button", { class: "sp-mini-btn sp-solid", onclick: async () => (phone.toast((await app.respondFriendRequest(r.eventId, true)).ok ? "已添加为联系人" : "操作失败"), render()) }, "接受")
          );
          return h(
            "li",
            null,
            h(
              "div",
              { class: "sp-row" },
              h("button", { class: "sp-avbtn", "aria-label": "查看资料", onclick: () => phone.creating.push(personView(other)) }, pav(s, other, 44)),
              h("div", { class: "sp-row-main" }, h("div", { class: "sp-row-name" }, p?.name ?? "未知"), h("div", { class: "sp-row-sub" }, r.greeting || (r.from === "user" ? "你发出的申请" : "请求添加你为好友"))),
              status
            )
          );
        })
      ) : h("div", { class: "sp-empty" }, "暂时没有好友申请")
    );
  };
  render();
  return { el: el2, update: render };
}
function avatarEditor(phone, current, currentId, set) {
  const box = h("button", { class: "sp-prof-av", "aria-label": "更换头像", title: "从素材库选头像，或上传新的" });
  const render = () => box.replaceChildren(current(), h("span", { class: "sp-prof-cam" }, icon("camera", 14)));
  box.addEventListener("click", async () => {
    const id = await chooseImage(phone, "avatar", "选择头像", currentId());
    if (id === null) return;
    await set(id || null);
    render();
  });
  render();
  return box;
}
function dontsBlock(phone, personId, rerender) {
  const app = phone.app;
  const p = app.state?.people[personId];
  const list = p?.donts ?? [];
  return h(
    "div",
    null,
    h("div", { class: "sp-section-title sp-pad" }, `注意事项（${list.length}）`),
    h(
      "ul",
      { class: "sp-list sp-rounded" },
      ...list.map((t) => h("li", null, h("div", { class: "sp-row sp-row-compact" }, h("div", { class: "sp-row-main sp-wrap" }, t), h("button", { class: "sp-mini-btn", onclick: async () => (await app.removeDont(personId, t), rerender()) }, "删除")))),
      h("li", null, h("button", { class: "sp-row sp-row-compact sp-set-add", onclick: async () => {
        const v = await sheet(phone, "加一条注意事项", [{ label: "例如：TA 不会撒娇 / TA 说话不带语气词 / TA 不知道我在学画画", multiline: true }], "记下");
        if (!v) return;
        const r = await app.addDont(personId, v[0] ?? "");
        if (!r.ok) phone.toast(r.reason);
        rerender();
      } }, h("span", { class: "sp-row-main" }, "＋ 加一条")))
    ),
    h("p", { class: "sp-hint sp-pad" }, "聊天里长按 TA 的消息选“不像 TA”也会记到这里。所有 App 生成 TA 的内容时都会遵守。")
  );
}
function historyBlock(phone, personId, rerender) {
  const app = phone.app;
  const s = app.state;
  if (!s) return null;
  const list = personaHistory(s, app.chat(), personId);
  if (!list.length) return null;
  const diff = (a, b) => a === b ? null : h("div", { class: "sp-hist-diff" }, h("del", null, a || "（空）"), h("span", null, "→"), h("ins", null, b || "（空）"));
  return h(
    "div",
    null,
    h("div", { class: "sp-section-title sp-pad" }, `人设变化记录（${list.length}）`),
    h(
      "ul",
      { class: "sp-list sp-rounded sp-hist" },
      list.map(
        (c) => h(
          "li",
          null,
          h(
            "div",
            { class: "sp-hist-item" },
            h("div", { class: "sp-hist-head" }, h("span", { class: "sp-prof-tag" }, c.origin === "user" ? "手动修改" : "随剧情变化"), h("span", { class: "sp-hist-basis" }, c.basis), h("button", { class: "sp-mini-btn", onclick: async () => {
              if (!confirm("撤销这次人设变化？会恢复到变化之前的人设。")) return;
              const r = await app.revoke(c.eventId, true);
              phone.toast(r.ok ? "已撤销" : r.reason ?? "撤销失败");
              rerender();
            } }, "撤销")),
            diff(c.before.summary, c.after.summary),
            diff(c.before.speechStyle, c.after.speechStyle)
          )
        )
      )
    ),
    h("p", { class: "sp-hint sp-pad" }, "随剧情的变化跟着楼层走：重新生成或回退到变化之前，人设会自动恢复。")
  );
}
var SOURCE_LABEL = { manual: "手动创建", worldbook: "世界书", character: "角色卡", story: "剧情中出现", generated: "模型生成" };
async function removePerson(phone, personId, mode, after) {
  const s = phone.app.state;
  const name = s ? displayName(s, personId) : "这个人";
  const msg = mode === "contact" ? `从通讯录删除「${name}」？
会话也会从列表里移除，资料保留在“其他人物”里，之后可以重新添加。` : `彻底删除「${name}」？
资料、联系人和会话都会移除，之后的手机更新里也不会再出现这个人（已经写进正文的剧情不受影响）。
适合删掉读取错误的人物。`;
  if (!confirm(msg)) return;
  const r = await phone.app.deletePerson(personId, mode);
  phone.toast(r.ok ? "已删除" : r.reason);
  if (r.ok) after?.();
}
function personView(personId) {
  return (phone) => {
    const pane = phone.creating;
    const back = phone.backFn(pane);
    const app = phone.app;
    const body = h("div", { class: "sp-app-body sp-profile" });
    const el2 = h("div", { class: "sp-app-screen" }, h("header", { class: "sp-nav sp-nav-plain" }, phone.backButton(pane), h("div", { class: "sp-nav-title" }), h("div", { class: "sp-nav-right" })), body);
    const render = () => {
      const s = app.state;
      const p = s?.people[personId];
      if (!s || !p) return body.replaceChildren(h("div", { class: "sp-empty" }, "人物不存在"));
      const c = s.contacts[personId];
      const nameIn = h("input", { class: "sp-inline-field", value: p.name, maxlength: 40, "aria-label": "名字" });
      const remark = h("input", { class: "sp-inline-field", value: c?.remark ?? "", placeholder: "未设置", maxlength: 40, "aria-label": "备注名" });
      const sign = h("input", { class: "sp-inline-field", value: p.signature ?? "", placeholder: "未设置", maxlength: 60, "aria-label": "个性签名" });
      const bday = h("input", { class: "sp-inline-field", value: p.birthday ?? "", placeholder: "月-日，例如 03-21", maxlength: 5, "aria-label": "生日" });
      const summary = h("textarea", { class: "sp-field", rows: 3, value: p.summary, placeholder: "身份、性格、和你的关系（只写确定的）" });
      const style = h("textarea", { class: "sp-field", rows: 2, value: p.speechStyle ?? "", placeholder: "说话习惯（可选）" });
      const save = async () => {
        if (bday.value.trim() && !/^\d{2}-\d{2}$/.test(bday.value.trim())) return phone.toast("生日格式：月-日，例如 03-21");
        const r = await app.updatePerson(personId, { name: nameIn.value, remark: remark.value, signature: sign.value, summary: summary.value, speechStyle: style.value, birthday: bday.value });
        phone.toast(r.ok ? "已保存" : r.reason);
        render();
      };
      const inline = (label, input) => h("label", { class: "sp-cell sp-cell-row sp-inline" }, h("span", { class: "sp-cell-text" }, label), input);
      const pending = c ? void 0 : friendRequests(s, app.chat()).find((r) => r.status === "pending" && (r.to === personId || r.from === personId));
      body.replaceChildren(
        ...nn(
          h(
            "div",
            { class: "sp-prof-head" },
            avatarEditor(
              phone,
              () => pav(app.state ?? s, personId, 72),
              () => app.state?.people[personId]?.avatar,
              (id) => app.updatePerson(personId, { avatar: id })
            ),
            h(
              "div",
              { class: "sp-prof-text" },
              h("div", { class: "sp-prof-name" }, displayName(s, personId)),
              c?.remark ? h("div", { class: "sp-prof-sub" }, `名字：${p.name}`) : null,
              h("div", { class: "sp-prof-sub" }, p.signature || "这个人很懒，什么都没写"),
              h("span", { class: "sp-prof-tag" }, SOURCE_LABEL[p.source] ?? "")
            )
          ),
          c ? h(
            "div",
            { class: "sp-prof-actions" },
            h("button", { class: "sp-prof-act", onclick: () => phone.openDetail(pane, chatView3(personId)) }, icon("chat", 20), "发消息"),
            h("button", { class: "sp-prof-act", onclick: async () => phone.toast((await app.pat({ dm: personId }, personId)).ok ? `你拍了拍「${displayName(s, personId)}」` : "对方不是可聊天的联系人") }, icon("hand", 20), "拍一拍"),
            h("button", { class: "sp-prof-act", onclick: () => pane.push(transferView(personId)) }, icon("wallet", 20), "转账")
          ) : null,
          h("div", { class: "sp-section-title sp-pad" }, "资料"),
          h("div", { class: "sp-cells sp-grouped" }, inline("名字", nameIn), c ? inline("备注", remark) : null, inline("签名", sign), inline("生日", bday)),
          h("div", { class: "sp-section-title sp-pad" }, "人设（会提供给模型）"),
          h("div", { class: "sp-pad" }, summary, style),
          h("div", { class: "sp-pad" }, h("button", { class: "sp-btn-primary", onclick: () => void save() }, "保存资料")),
          dontsBlock(phone, personId, render),
          historyBlock(phone, personId, render),
          h(
            "div",
            { class: "sp-cells sp-grouped sp-mt" },
            c ? h("button", { class: "sp-cell sp-cell-row sp-danger", onclick: () => void removePerson(phone, personId, "contact", back) }, h("span", { class: "sp-cell-text" }, "删除联系人（保留资料）")) : null,
            h("button", { class: "sp-cell sp-cell-row sp-danger", onclick: () => void removePerson(phone, personId, "all", back) }, h("span", { class: "sp-cell-text" }, "删除这个人物（连资料一起）"))
          ),
          c ? h(
            "div",
            { class: "sp-cells sp-grouped sp-mt" },
            h("label", { class: "sp-cell sp-cell-row sp-inline" }, h("span", { class: "sp-cell-text" }, "置顶聊天"), switchEl(c.pinned, (v) => void app.updatePerson(personId, { pinned: v }))),
            h("label", { class: "sp-cell sp-cell-row sp-inline" }, h("span", { class: "sp-cell-text" }, "消息免打扰"), switchEl(c.muted, (v) => void app.updatePerson(personId, { muted: v }))),
            h("button", { class: "sp-cell sp-cell-row sp-danger", onclick: async () => (await app.setBlocked(personId, !c.blocked), render()) }, h("span", { class: "sp-cell-text" }, c.blocked ? "解除拉黑" : "拉黑（只在本 App）"))
          ) : p.status ? h(
            "div",
            { class: "sp-cells sp-grouped sp-mt" },
            h("div", { class: "sp-cell sp-cell-row" }, h("span", { class: "sp-cell-text" }, p.status === "dead" ? "这个人已经不在了，不会出现在通讯录里" : "这个人现在联系不上（失踪 / 下落不明）")),
            h("button", { class: "sp-cell sp-cell-row", onclick: async () => (await app.updatePerson(personId, { status: null }), render()) }, h("span", { class: "sp-cell-text sp-accent" }, p.status === "dead" ? "设定有误：其实还在世" : "已经找到 / 恢复联系"))
          ) : pending ? h("p", { class: "sp-hint sp-center sp-mt" }, pending.from === "user" ? "好友申请已发送，等待对方验证" : "对方向你发了好友申请，可以在“新的朋友”里处理") : h(
            "div",
            { class: "sp-cells sp-grouped sp-mt" },
            h("button", { class: "sp-cell sp-cell-row", onclick: async () => (phone.toast((await app.addContact(personId)).ok ? "已添加为联系人" : "添加失败"), render()) }, h("span", { class: "sp-cell-text sp-accent" }, "直接加为联系人（已经认识）")),
            h(
              "button",
              {
                class: "sp-cell sp-cell-row",
                onclick: async () => {
                  const v = await sheet(phone, "发送好友申请", [{ label: "申请附言（可以留空）", placeholder: "例如：我是今天坐你旁边的" }], "发送");
                  if (!v) return;
                  phone.toast((await app.sendFriendRequest(personId, v[0] ?? "")).ok ? "好友申请已发送" : "发送失败");
                  render();
                }
              },
              h("span", { class: "sp-cell-text sp-accent" }, "发送好友申请")
            )
          )
        )
      );
    };
    render();
    return { el: el2, personId };
  };
}
function meView(phone) {
  const pane = phone.creating;
  const app = phone.app;
  const body = h("div", { class: "sp-app-body sp-profile" });
  const el2 = h("div", { class: "sp-app-screen" }, h("header", { class: "sp-nav sp-nav-plain" }, phone.backButton(pane), h("div", { class: "sp-nav-title" }, "个人资料"), h("div", { class: "sp-nav-right" })), body);
  const render = () => {
    const s = app.state;
    if (!s) return body.replaceChildren(h("div", { class: "sp-empty" }, "先在酒馆里打开一个聊天"));
    const me = s.me ?? {};
    const nick = h("input", { class: "sp-inline-field", value: me.nickname ?? "", placeholder: names().user, maxlength: 40, "aria-label": "昵称" });
    const sign = h("input", { class: "sp-inline-field", value: me.signature ?? "", placeholder: "未设置", maxlength: 60, "aria-label": "个性签名" });
    const bday = h("input", { class: "sp-inline-field", value: me.birthday ?? "", placeholder: "月-日，例如 03-21", maxlength: 5, "aria-label": "生日" });
    const cover2 = h("span", { class: "sp-thumb sp-thumb-wide" });
    void imageUrl(me.cover).then((u) => u && (cover2.style.backgroundImage = `url("${u}")`));
    body.replaceChildren(
      h(
        "div",
        { class: "sp-prof-head" },
        avatarEditor(
          phone,
          () => pav(app.state ?? s, "user", 72),
          () => app.state?.me?.avatar,
          (id) => app.setMe({ avatar: id ?? void 0 })
        ),
        h("div", { class: "sp-prof-text" }, h("div", { class: "sp-prof-name" }, me.nickname || names().user), h("div", { class: "sp-prof-sub" }, me.signature || "还没有签名"))
      ),
      h("div", { class: "sp-cells sp-grouped" }, h("label", { class: "sp-cell sp-cell-row sp-inline" }, h("span", { class: "sp-cell-text" }, "昵称"), nick), h("label", { class: "sp-cell sp-cell-row sp-inline" }, h("span", { class: "sp-cell-text" }, "签名"), sign), h("label", { class: "sp-cell sp-cell-row sp-inline" }, h("span", { class: "sp-cell-text" }, "生日"), bday)),
      h(
        "div",
        { class: "sp-cells sp-grouped" },
        h(
          "button",
          {
            class: "sp-cell sp-cell-row",
            onclick: async () => {
              const id = await chooseImage(phone, "cover", "朋友圈封面", me.cover);
              if (id === null) return;
              await app.setMe({ cover: id || void 0 });
              render();
            }
          },
          h("span", { class: "sp-cell-text" }, "朋友圈封面"),
          me.cover ? cover2 : h("span", { class: "sp-cell-val" }, "未设置"),
          h("span", { class: "sp-chev" }, icon("chevron", 15))
        ),
        me.cover ? h("button", { class: "sp-cell sp-cell-row sp-danger", onclick: async () => (await app.setMe({ cover: void 0 }), render()) }, h("span", { class: "sp-cell-text" }, "移除封面")) : null
      ),
      h("div", { class: "sp-pad" }, h("button", { class: "sp-btn-primary", onclick: async () => (phone.toast((/^\d{2}-\d{2}$/.test(bday.value.trim()) || !bday.value.trim()) && (await app.setMe({ nickname: nick.value, signature: sign.value, birthday: bday.value.trim() })).ok ? "已保存" : "保存失败"), render()) }, "保存")),
      h("p", { class: "sp-hint sp-pad" }, "头像和封面图片只保存在这台设备的浏览器里，不会发给模型。昵称为空时使用酒馆里的用户名。")
    );
  };
  render();
  return { el: el2 };
}
var meViewFactory = meView;
function lockView(phone, unlock) {
  const app = phone.app;
  const s = app.state;
  const items = s ? convList(s, app.chat()).filter((c) => c.unread && !(c.person && s.contacts[c.person.id]?.muted)).slice(0, 4) : [];
  const openConv = (key, isGroup) => {
    unlock();
    openConversation(phone, key, isGroup);
  };
  let startY = null;
  let pid = -1;
  const layer = () => el2.closest(".sp-lock");
  const dy = (e) => (e.clientY - (startY ?? e.clientY)) / phone.scale();
  const el2 = h(
    "div",
    {
      class: "sp-lock-inner",
      onpointerdown: (e) => {
        if (e.button !== 0 || e.target.closest("button")) return;
        startY = e.clientY;
        pid = e.pointerId;
        el2.setPointerCapture(e.pointerId);
        layer()?.classList.add("sp-lock-drag");
      },
      onpointermove: (e) => {
        if (startY === null || e.pointerId !== pid) return;
        const d = Math.min(0, dy(e));
        const l = layer();
        if (l) l.style.transform = `translateY(${d}px)`;
      },
      onpointerup: (e) => {
        if (startY === null || e.pointerId !== pid) return;
        const d = dy(e);
        startY = null;
        const l = layer();
        l?.classList.remove("sp-lock-drag");
        if (d < -50) {
          if (l) l.style.transform = "translateY(-100%)";
          unlock();
        } else if (l) l.style.transform = "";
      },
      onpointercancel: () => {
        startY = null;
        const l = layer();
        l?.classList.remove("sp-lock-drag");
        if (l) l.style.transform = "";
      }
    },
    ...lockClock(phone),
    h(
      "div",
      { class: "sp-lock-notes" },
      ...todayNotes(phone, unlock),
      items.map(
        (c) => h(
          "button",
          { class: "sp-lock-note", onclick: () => openConv(c.key, !!c.group) },
          h("span", { class: "sp-banner-app" }, "消息"),
          h("b", null, c.title),
          h("span", { class: "sp-banner-text" }, c.unread > 1 ? `${c.unread} 条新消息` : c.last?.text ?? "")
        )
      )
    ),
    h("button", { class: "sp-lock-hint", onclick: () => unlock() }, "点按或上滑解锁")
  );
  return el2;
}
function lockClock(phone) {
  const s = phone.app.state;
  const now2 = s ? storyNow(s, phone.app.chat()) : { minutes: realMinutes(), source: "real" };
  const p = parts(now2.minutes);
  const l = lunarOf(now2.minutes);
  const w = s && now2.source !== "real" ? weatherOn(now2.place ?? "", now2.minutes, now2.weather) : null;
  const out = [
    h("div", { class: "sp-lock-date" }, now2.label || `${p.m}月${p.d}日 ${WEEKDAYS[p.wd]}`, l && !now2.label ? h("span", { class: "sp-lock-lunar" }, `${l.month}${l.day}`) : null),
    h("div", { class: "sp-lock-time" }, timeStr(p)),
    w ? h("div", { class: "sp-lock-weather" }, icon(weatherGlyph(String(w.cond)), 16), `${now2.place ? `${now2.place} ` : ""}${w.cond} ${w.lo}°~${w.hi}°`) : null
  ];
  return out.filter((x) => !!x);
}
function todayNotes(phone, unlock) {
  const s = phone.app.state;
  if (!s) return [];
  const now2 = storyNow(s, phone.app.chat());
  if (now2.source === "real") return [];
  return upcoming(s, phone.app.chat(), now2.minutes, 1, { real: phone.settings.festivals }).slice(0, 3).map(
    (u) => h(
      "button",
      { class: "sp-lock-note", onclick: () => (unlock(), phone.openApp("calendar", appRoot("calendar"))) },
      h("span", { class: "sp-banner-app" }, "日历"),
      h("b", null, u.item.title),
      h("span", { class: "sp-banner-text" }, `${u.inDays === 0 ? "今天" : "明天"}${u.item.time ? ` ${u.item.time}` : ""}${u.item.note ? ` · ${u.item.note}` : ""}`)
    )
  );
}
function openConversation(phone, key, isGroup = false) {
  const pane = phone.openApp("messages", messagesApp("chats"));
  pane.popToRoot();
  phone.openDetail(pane, isGroup ? groupChatView(key) : chatView3(key));
}
function openMoments(phone) {
  const pane = phone.openApp("messages", messagesApp("chats"));
  pane.popToRoot();
  pane.push(momentsView);
}
var PICK_GLYPHS = ["chat", "square", "bag", "gear", "wallet", "calendar", "weather", "book", "photo", "star", "note", "search", "heart", "heart2", "moments", "person", "me", "mail", "bell", "home", "globe", "gift", "cart", "box", "camera", "clock", "cake", "sparkle", "sun", "cloud", "rain", "snow", "fire", "smile", "location", "link", "palette", "grid", "hash", "mic"];
function appEditView(id) {
  return (phone) => {
    const a = APPS.find((x) => x.id === id);
    const home = phone.settings.home;
    const cur2 = () => home.custom[id] ??= {};
    const save = () => {
      const c = home.custom[id];
      if (c) {
        for (const k of Object.keys(c)) if (!c[k]) delete c[k];
      }
      if (c && !Object.keys(c).length) delete home.custom[id];
      saveSettings();
      phone.app.emit();
      draw();
    };
    const body = h("div", { class: "sp-app-body sp-form sp-appedit" });
    const el2 = h("div", { class: "sp-app-screen" }, nav(phone, "编辑 App"), body);
    const colorInput = (label, key, fallback) => {
      const inp = h("input", { type: "color", value: cur2()[key] || fallback });
      inp.addEventListener("change", () => (cur2()[key] = inp.value, save()));
      return h("label", { class: "sp-appedit-color" }, inp, h("span", null, label));
    };
    const draw = () => {
      const c = home.custom[id] ?? {};
      const name = h("input", { class: "sp-field", value: c.name ?? "", placeholder: a.name, maxlength: 8 });
      name.addEventListener("change", () => (cur2().name = name.value.trim(), save()));
      body.replaceChildren(
        ...nn(
          h("div", { class: "sp-appedit-prev" }, appIconEl(a, 34), h("span", null, c.name || a.name)),
          h("label", { class: "sp-label" }, "名字（最多 8 个字）", name),
          h("div", { class: "sp-label" }, "图标"),
          h(
            "div",
            { class: "sp-appedit-glyphs" },
            PICK_GLYPHS.map((g) => h("button", { class: `sp-appedit-glyph${(c.glyph || a.glyph) === g ? " sp-on" : ""}`, "aria-label": g, onclick: () => (cur2().glyph = g === a.glyph ? "" : g, save()) }, icon(g, 20)))
          ),
          h(
            "div",
            { class: "sp-api-row" },
            h(
              "button",
              {
                class: "sp-btn-small",
                onclick: async () => {
                  const img = await chooseImage(phone, "icon", "App 图标", c.image ?? null);
                  if (img === null) return;
                  cur2().image = img;
                  save();
                }
              },
              c.image ? "换一张图片" : "用图片做图标"
            ),
            c.image ? h("button", { class: "sp-btn-small", onclick: () => (cur2().image = "", save()) }, "不用图片") : null
          ),
          h("div", { class: "sp-label" }, "颜色（设置后不再跟随主题）"),
          h("div", { class: "sp-appedit-colors" }, colorInput("底色", "c1", a.colors[0]), colorInput("渐变", "c2", a.colors[1]), colorInput("图标", "fg", "#ffffff")),
          c.c1 || c.c2 || c.fg ? h("button", { class: "sp-btn-small", onclick: () => (cur2().c1 = "", cur2().c2 = "", cur2().fg = "", save()) }, "颜色跟随主题") : null,
          h("button", { class: "sp-btn-plain", onclick: () => (delete home.custom[id], save()) }, "恢复默认名字、图标和颜色"),
          h(
            "button",
            {
              class: "sp-cell sp-danger",
              onclick: () => {
                if (!confirm(`在主屏幕上隐藏「${c.name || a.name}」？可以在 设置 → App 与锁屏 里重新显示。`)) return;
                home.hidden = [.../* @__PURE__ */ new Set([...home.hidden, id])];
                save();
                phone.backFn(phone.activePane)();
              }
            },
            "在主屏幕隐藏"
          )
        )
      );
    };
    draw();
    return { el: el2 };
  };
}

// src/ui/settings-view.ts
function settingsView(phone) {
  return buildSettings(phone, "system");
}
var DATA_NOTES = [
  ["聊天、联系人、朋友圈、广场、订单、日程、信件、通话记录", "存在聊天文件里，跟着聊天和分支走；剧情回退、换一条回复，这些也会跟着变。"],
  ["备忘录、收藏、购物车、收货地址、我的邮箱和签名、已读状态", "也存在聊天文件里，但不跟剧情回退，换回复不会丢。"],
  ["外观、主题、阅读设置、广场显示偏好、备用 API", "存在酒馆的扩展设置里，所有聊天通用。备用 API 的密钥是明文保存的。"],
  ["素材库图片（头像、表情、壁纸、相册照片……）", "存在这个浏览器的本地数据库里。换浏览器、换设备或清除网站数据会丢，可以在素材库里导出备份。"],
  ["书架（导入的小说）", "也存在这个浏览器的本地数据库里，所有聊天共用。"],
  ["哪些会发给模型", "人设、世界书摘录、最近的剧情和手机里的相关记录。图片本身、整本小说、备忘录、收藏不会发，除非你分享到聊天里。"]
];
var CATS = [
  [
    { id: "look", label: "外观与主题", hint: "配色 · 花纹 · 图标 · 壁纸", glyph: "palette", color: "#ff7a59" },
    { id: "case", label: "机身与手机壳", hint: "颜色 · 材质 · 背面", glyph: "split", color: "#8e8e93" },
    { id: "deco", label: "公仔与装饰", hint: "耳朵 · 大头 · 挂饰", glyph: "heart", color: "#ff6fa3" },
    { id: "place", label: "位置与大小", hint: "缩放 · 收起后", glyph: "resize", color: "#5e9cff" }
  ],
  [
    { id: "time", label: "剧情与时间", hint: "时间 · 地点 · 天气 · MVU", glyph: "clock", color: "#34c759" },
    { id: "model", label: "模型与更新", hint: "API · 自动更新 · 正文", glyph: "sparkle", color: "#7a5cff" },
    { id: "apps", label: "App 与锁屏", hint: "显示哪些 App", glyph: "grid", color: "#ffb340" },
    { id: "data", label: "数据与存储", hint: "素材库 · 书架 · 说明", glyph: "box", color: "#30b0c7" }
  ]
];
function settingsPage(page) {
  return (phone) => buildSettings(phone, "system", page);
}
function chatSettingsView(phone) {
  return buildSettings(phone, "chat");
}
function buildSettings(phone, scope, page) {
  const pane = phone.creating;
  const back = phone.backFn(pane);
  const s = phone.settings;
  const t = s.theme;
  const changed = () => {
    phone.applyTheme();
    saveSettings();
  };
  const section = (title2, ...rows) => h("section", { class: "sp-set-section" }, h("div", { class: "sp-section-title" }, title2), h("div", { class: "sp-set-group" }, rows));
  const row = (label, control, note) => h("div", { class: "sp-set-row" }, h("span", { class: "sp-set-label" }, label, note ? h("small", null, note) : null), control);
  const slider = (min, max, step, get, set, unit = "") => {
    const out = h("output", { class: "sp-set-val" }, `${get()}${unit}`);
    const input = h("input", { type: "range", min, max, step, value: String(get()) });
    const fill = () => input.style.setProperty("--p", `${(Number(input.value) - min) / (max - min) * 100}%`);
    fill();
    input.addEventListener("input", () => {
      fill();
      set(Number(input.value));
      out.textContent = `${input.value}${unit}`;
      changed();
    });
    return h("span", { class: "sp-set-slider" }, input, out);
  };
  const colorRow = (label, get, set, presets, note) => {
    const chip = h("button", { class: "sp-set-color", style: { background: get() }, "aria-label": `${label}：点开调色`, "aria-expanded": "false" });
    const panel = h("div", { class: "sp-wheel-panel sp-hidden" });
    const apply = (v) => {
      set(v);
      chip.style.background = v;
      changed();
    };
    const remember = (v) => {
      s.recentColors = [v, ...s.recentColors.filter((c) => c !== v)].slice(0, 10);
      saveSettings();
    };
    chip.addEventListener("click", (e) => {
      e.preventDefault();
      const open = panel.classList.contains("sp-hidden");
      if (open) panel.replaceChildren(colorWheel({ value: get(), recent: s.recentColors, onInput: apply, onCommit: remember }));
      panel.classList.toggle("sp-hidden", !open);
      chip.setAttribute("aria-expanded", String(open));
    });
    return h(
      "div",
      { class: "sp-color-block" },
      h(
        "div",
        { class: "sp-set-row" },
        h("span", { class: "sp-set-label" }, label, note ? h("small", null, note) : null),
        h(
          "span",
          { class: "sp-color-ctl" },
          presets ? h(
            "span",
            { class: "sp-swatches sp-mini" },
            presets.map(
              (v) => h("button", {
                class: "sp-swatch",
                style: { background: v },
                "aria-label": `预设颜色 ${v}`,
                onclick: (e) => {
                  e.preventDefault();
                  apply(v);
                  remember(v);
                  if (!panel.classList.contains("sp-hidden")) panel.replaceChildren(colorWheel({ value: v, recent: s.recentColors, onInput: apply, onCommit: remember }));
                }
              })
            )
          ) : null,
          chip
        )
      ),
      panel
    );
  };
  const toggle = (get, set) => switchEl(get(), (v) => {
    set(v);
    changed();
  });
  const select = (options, get, set) => {
    const el3 = h("select", { class: "sp-set-select" }, options.map((o) => h("option", { value: o.value, selected: o.value === get() }, o.label)));
    el3.addEventListener("change", () => {
      set(el3.value);
      changed();
    });
    return el3;
  };
  const swatches = (values, apply, kind) => h(
    "div",
    { class: "sp-swatches" },
    values.map(
      (v) => h("button", {
        class: "sp-swatch",
        style: kind === "color" ? { background: v } : { backgroundImage: v },
        "aria-label": "选择",
        onclick: (e) => {
          e.preventDefault();
          apply(v);
          changed();
          refresh();
        }
      })
    )
  );
  const imageRow = (label, kind, get, set, note) => {
    const thumb2 = h("span", { class: "sp-thumb" });
    void imageUrl(get()).then((u) => u && (thumb2.style.backgroundImage = `url("${u}")`));
    return h(
      "div",
      { class: "sp-set-row" },
      h("span", { class: "sp-set-label" }, label, note ? h("small", null, note) : null),
      h(
        "span",
        { class: "sp-color-ctl" },
        get() ? thumb2 : null,
        h(
          "button",
          {
            class: "sp-mini-btn",
            onclick: async (e) => {
              e.preventDefault();
              const id = await chooseImage(phone, kind, label, get());
              if (id === null) return;
              set(id || null);
              changed();
              refresh();
            }
          },
          get() ? "更换" : "选择"
        )
      )
    );
  };
  const bubbleRows = (label, b) => [
    colorRow(`${label}气泡颜色`, () => b.bg, (v) => b.bg = v),
    row(`${label}气泡透明度`, slider(0, 100, 1, () => b.transparency, (v) => b.transparency = v, "%"), "0% 不透明，100% 全透明"),
    colorRow(`${label}文字颜色`, () => b.text, (v) => b.text = v)
  ];
  const preview2 = h(
    "div",
    { class: "sp-preview" },
    h("div", { class: "sp-msg sp-other" }, h("div", { class: "sp-bubble" }, "今天下雨了，记得带伞。")),
    h("div", { class: "sp-msg sp-mine" }, h("div", { class: "sp-bubble" }, "收到～你也是"))
  );
  const systemPreview = () => {
    const icons = (ids) => ids.map((id) => phone.appMeta(id)?.iconEl()).filter((x) => !!x);
    const mini = h(
      "div",
      { class: "sp-mini-home", "aria-hidden": "true" },
      h("div", { class: "sp-mini-status" }, h("span", null, "9:41"), h("i")),
      h("div", { class: "sp-mini-grid" }, icons(["wallet", "calendar", "weather", "photos", "favorites", "notes", "diary", "search"])),
      h("div", { class: "sp-mini-dock" }, icons(["messages", "square", "shop", "settings"]))
    );
    const btn = (label, kind) => h("button", { class: "sp-mini-btn", onclick: () => phone.peek(kind) }, label);
    return h(
      "section",
      { class: "sp-set-section sp-preview-block" },
      mini,
      h("div", { class: "sp-peek" }, h("div", { class: "sp-peek-title" }, "实时预览"), h("p", { class: "sp-set-note" }, "改动会马上显示在左边和手机上。想看完整效果："), btn("看看主屏", "home"), btn("看看锁屏", "lock"), btn("看看收起后", "decor"))
    );
  };
  const chatPreview = () => {
    const showAv = t.showAvatars;
    const line = (mine, content) => h(
      "div",
      { class: `sp-msg ${mine ? "sp-mine" : "sp-other"} sp-run-first sp-run-last` },
      showAv && !mine ? h("div", { class: "sp-msg-av" }, avatar("林", 36)) : null,
      h("div", { class: "sp-msg-col" }, content),
      showAv && mine ? h("div", { class: "sp-msg-av" }, avatar("我", 36)) : null
    );
    const bubble = (text) => h("div", { class: "sp-bubble" }, text);
    return h(
      "section",
      { class: "sp-set-section" },
      h(
        "div",
        { class: "sp-msgs-wrap sp-chat-bg sp-preview-chat", "aria-hidden": "true" },
        h(
          "div",
          { class: "sp-msgs" },
          h("div", { class: "sp-sysmsg" }, "“林澈”拍了拍我"),
          line(false, bubble("今天下雨了，记得带伞。")),
          line(true, bubble("收到～你也是")),
          line(false, h("div", { class: "sp-bubble sp-voice", style: { width: "96px" } }, icon("wave", 18), h("span", null, "6″"))),
          line(true, h("div", { class: "sp-sticker" }, "🫶"))
        )
      ),
      h("p", { class: "sp-set-note" }, "下面的改动会立即显示在这段示例对话里。")
    );
  };
  const stickerSection = () => {
    const grid2 = h("div", { class: "sp-st-manage" });
    const fill = async () => {
      const list = await myStickers(phone);
      grid2.replaceChildren(
        ...list.length ? list.map((st) => {
          const img = h("span", { class: "sp-st-img" });
          void imageUrl(st.id).then((u) => u && (img.style.backgroundImage = `url("${u}")`));
          return h(
            "div",
            { class: "sp-st-item" },
            img,
            h("span", { class: `sp-st-meaning${st.meaning ? "" : " sp-warn"}` }, st.meaning || "未写含义（不会发给模型）"),
            h("button", { class: "sp-mini-btn", onclick: () => void editMeaning(phone, st.id, st.meaning).then((m) => m && void fill()) }, "改含义")
          );
        }) : [h("p", { class: "sp-set-note" }, "还没有上传表情。")]
      );
    };
    void fill();
    return section(
      "我的表情",
      h("div", { class: "sp-set-row sp-set-block" }, grid2, h("button", { class: "sp-mini-btn", onclick: async () => await addStickers(phone) && void fill() }, "＋ 上传表情（可多选）")),
      h("p", { class: "sp-set-note" }, "含义是写给模型看的，人物发表情时按含义来选；没写含义的只有你自己能看到。删除表情在 设置 → 素材库。")
    );
  };
  const outfitSection = () => {
    const card3 = (name, th, onClick, onEdit) => {
      const b = h(
        "button",
        { class: "sp-outfit", title: onEdit ? `${name}（右键编辑）` : name, onclick: onClick },
        h("span", { class: "sp-outfit-prev", style: { background: th.wallpaper ?? "var(--sp-bg2)" } }, h("i", { style: { background: th.caseColor ?? "#ddd" } }), th.caseCharacter && th.caseCharacter !== "none" ? h("em", null, CASE_CHARACTERS.find((c) => c.value === th.caseCharacter)?.label.slice(-2) ?? "") : null),
        h("span", { class: "sp-outfit-name" }, name)
      );
      if (onEdit)
        b.addEventListener("contextmenu", (e) => {
          e.preventDefault();
          onEdit();
        });
      return b;
    };
    const apply = (th) => {
      Object.assign(t, structuredClone(th));
      changed();
      refresh();
    };
    const saveNew = async () => {
      const v = await sheet(phone, "保存当前装扮", [{ label: "方案名字", placeholder: "例如：冬天白熊、黑金皮革" }], "保存");
      if (!v || !v[0]?.trim()) return;
      s.outfits = [{ id: `of_${Date.now().toString(36)}`, name: v[0].trim().slice(0, 20), theme: structuredClone(t), created: Date.now() }, ...s.outfits];
      saveSettings();
      refresh();
      phone.toast("已保存，之后可以随时换回来");
    };
    const edit = async (o) => {
      const v = await sheet(phone, "编辑装扮方案", [{ label: "名字", value: o.name }], "保存", { label: "用现在的外观覆盖这个方案", key: "overwrite" });
      if (!v) return;
      o.name = (v[0] ?? o.name).trim().slice(0, 20) || o.name;
      if (v[1] === "overwrite") o.theme = structuredClone(t);
      saveSettings();
      refresh();
    };
    const del = (o) => {
      if (!confirm(`删除装扮方案「${o.name}」？`)) return;
      s.outfits = s.outfits.filter((x) => x !== o);
      saveSettings();
      refresh();
    };
    return section(
      "装扮方案",
      h(
        "div",
        { class: "sp-set-row sp-set-block" },
        h(
          "div",
          { class: "sp-outfits" },
          h("button", { class: "sp-outfit sp-outfit-add", onclick: () => void saveNew() }, h("span", { class: "sp-outfit-prev" }, icon("plus", 22)), h("span", { class: "sp-outfit-name" }, "保存当前")),
          ...s.outfits.map(
            (o) => card3(
              o.name,
              o.theme,
              () => apply(o.theme),
              () => void pickPerson(phone, o.name, [
                { id: "apply", name: "换上" },
                { id: "edit", name: "改名 / 用现在的外观覆盖" },
                { id: "del", name: "删除" }
              ]).then((act) => act === "apply" ? apply(o.theme) : act === "edit" ? void edit(o) : act === "del" ? del(o) : void 0)
            )
          ),
          ...OUTFIT_PRESETS.map((p) => card3(p.name, p.theme, () => apply(p.theme)))
        )
      ),
      h("p", { class: "sp-set-note" }, "装扮方案会保存整套外观：主题、壁纸、机身、手机壳、公仔、挂饰、气泡和你选的素材图。右键自己的方案可以改名、覆盖或删除。")
    );
  };
  const timeSection = () => {
    const st = phone.app.state;
    const now2 = st ? storyNow(st, phone.app.chat()) : null;
    const src = { mvu: "MVU 变量", story: "正文判断", user: "手动设置", real: "还不知道（暂用现实时间）" }[now2?.source ?? "real"];
    const text = now2 && now2.source !== "real" ? `${now2.label ? `${now2.label} · ` : ""}${dateStr(parts(now2.minutes))} ${timeStr(parts(now2.minutes))}${now2.place ? ` · ${now2.place}` : ""}${now2.weather ? ` · ${now2.weather}` : ""}` : "未设定";
    const pathInput = (get, set, ph) => {
      const i = h("input", { class: "sp-inline-field sp-path-field", value: get(), placeholder: ph });
      i.addEventListener("change", () => (set(i.value.trim()), saveSettings()));
      return i;
    };
    const importBtn = h("button", { class: "sp-mini-btn" }, "从世界书读取节日");
    importBtn.addEventListener("click", async () => {
      importBtn.disabled = true;
      importBtn.textContent = "读取中…";
      const r = await phone.app.importFestivals();
      importBtn.disabled = false;
      importBtn.textContent = "从世界书读取节日";
      phone.toast(typeof r === "string" ? r : r ? `已加入 ${r} 个节日到日历` : "世界书里没有找到节日");
    });
    return section(
      "剧情时间",
      h("div", { class: "sp-set-row" }, h("span", { class: "sp-set-label" }, "现在", h("small", null, `来源：${src}`)), h("span", { class: "sp-color-ctl" }, h("span", { class: "sp-set-val sp-wide" }, text), h("button", { class: "sp-mini-btn", onclick: () => void clockSheet(phone).then(refresh) }, "修改"))),
      row("从状态栏读时间", toggle(() => s.statusTime, (v) => s.statusTime = v), "正文后有状态栏、日历栏或摘要写了时间（例如 [Time|…]、[Current|…]），就直接用，不调用模型"),
      row("MVU 时间变量", pathInput(() => s.mvuTimePath, (v) => s.mvuTimePath = v, "留空自动找，如 世界.时间"), "卡里有时间变量时，每段正文后自动读取，不调用模型"),
      row("MVU 地点变量", pathInput(() => s.mvuPlacePath, (v) => s.mvuPlacePath = v, "留空自动找")),
      row("MVU 天气变量", pathInput(() => s.mvuWeatherPath, (v) => s.mvuWeatherPath = v, "留空自动找")),
      row("日历显示现实节日", toggle(() => s.festivals, (v) => s.festivals = v), "含农历节日；架空世界可以关掉，改用世界书节日"),
      h("div", { class: "sp-set-row" }, h("span", { class: "sp-set-label" }, "世界书节日", h("small", null, "让模型从世界书找出节日，加进日历（调用一次模型）")), importBtn),
      h("p", { class: "sp-set-note" }, "没有 MVU 时，正文后的自动更新会顺便判断时间；手机上聊天时，每条消息让时间往前走一两分钟。")
    );
  };
  const body = h("div", { class: "sp-app-body sp-settings" });
  const embedded = phone.embedding;
  const sysPreview = () => embedded ? h("span", { class: "sp-hidden" }) : systemPreview();
  const side = scope === "system" && !page && pane.width >= WIDE ? split(phone, pane, () => h("div", { class: "sp-empty" }, "选左边的一个分类")) : null;
  let current = null;
  const openPage = (id) => {
    current = id;
    if (side) {
      side.open(settingsPage(id), { replace: true });
      for (const b of body.querySelectorAll(".sp-set-cat")) b.classList.toggle("sp-on", b.dataset.cat === id);
    } else pane.push(settingsPage(id));
  };
  const lookSections = () => [
    section(
      "花纹",
      h(
        "div",
        { class: "sp-set-row sp-set-block" },
        h(
          "div",
          { class: "sp-pattern-grid" },
          PATTERNS.map(
            (pt) => h(
              "button",
              { class: `sp-pattern${(t.pattern ?? "none") === pt.id ? " sp-on" : ""}`, dataset: { pattern: pt.id }, title: pt.label, onclick: () => (t.pattern = pt.id, changed(), refresh()) },
              h("span", { class: "sp-pattern-prev", dataset: { pattern: pt.id } }),
              h("span", null, pt.label)
            )
          )
        )
      ),
      row("花纹用在", select([{ label: "壁纸和 App 背景", value: "both" }, { label: "只在壁纸", value: "wall" }, { label: "只在 App 背景", value: "app" }], () => t.patternOn ?? "both", (v) => t.patternOn = v)),
      row("花纹浓淡", slider(5, 60, 1, () => t.patternStrength ?? 18, (v) => t.patternStrength = v, "%"))
    ),
    section(
      "图标与 App",
      row("图标样式", select([{ label: "线条", value: "line" }, { label: "实心", value: "solid" }, { label: "手绘", value: "hand" }, { label: "彩色底（拟物）", value: "tile" }], () => t.iconStyle ?? "line", (v) => t.iconStyle = v)),
      row("圆角", select([{ label: "圆润", value: "round" }, { label: "标准", value: "normal" }, { label: "方正", value: "square" }], () => t.corner ?? "normal", (v) => t.corner = v)),
      row("广场、商店的颜色", select([{ label: "跟随主题", value: "theme" }, { label: "各自的品牌色", value: "brand" }], () => t.appAccent ?? "theme", (v) => t.appAccent = v), "跟随主题：所有 App 统一用上面的主题色")
    )
  ];
  const modelSections = () => {
    const api = normalizeApi(s.api);
    const feats = [
      { key: "update", label: "消息、朋友圈、正文后的更新" },
      { key: "square", label: "广场（路人帖子、热搜）" },
      { key: "shop", label: "商店（商品、送礼推荐）" },
      { key: "people", label: "导入 / 生成人物、摇一摇" },
      { key: "live", label: "电话、小游戏、收邮件、排课表" }
    ];
    const choices = [{ label: "酒馆主 API", value: "main" }, ...api.profiles.map((p) => ({ label: `${p.name}${p.model ? ` · ${p.model}` : ""}`, value: p.id }))];
    const keys = feats.map((f) => f.key);
    const same2 = keys.every((k) => api.use[k] === api.use.update);
    const setAll = (v) => {
      if (!v) return;
      for (const k of keys) api.use[k] = v;
      saveSettings();
      for (const el3 of perFeature.querySelectorAll("select")) el3.value = v;
    };
    const perFeature = h(
      "details",
      { class: "sp-set-adv", ...same2 ? {} : { open: true } },
      h("summary", null, "按功能分别选（进阶）"),
      h("p", { class: "sp-set-note" }, "例如广场、商店用便宜的小模型，消息更新用酒馆主 API。"),
      ...feats.map((f) => row(f.label, select(choices, () => api.use[f.key], (v) => (api.use[f.key] = v, saveSettings(), allSel.value = keys.every((k) => api.use[k] === api.use.update) ? api.use.update : ""))))
    );
    const allSel = h("select", { class: "sp-set-select", onchange: (e) => setAll(e.target.value) }, ...same2 ? [] : [h("option", { value: "" }, "各功能不同")], ...choices.map((c) => h("option", { value: c.value }, c.label)));
    allSel.value = same2 ? api.use.update : "";
    return [
      section(
        "API",
        h("p", { class: "sp-set-note" }, "默认手机里的内容都用酒馆当前连接的 API，不用设置。想省额度或换个模型，可以新建一套 OpenAI 兼容的 API。"),
        ...api.profiles.map(
          (p) => h(
            "button",
            { class: "sp-set-row sp-set-link", onclick: () => phone.openDetail(pane, apiEditView(p.id)) },
            h("span", { class: "sp-set-label" }, p.name, h("small", null, `${p.model || "还没选模型"} · ${p.url.replace(/^https?:\/\//, "").slice(0, 32)}`)),
            icon("chevron", 14)
          )
        ),
        h("button", { class: "sp-set-row sp-set-link sp-set-add", onclick: () => phone.openDetail(pane, apiEditView(null)) }, h("span", { class: "sp-set-label" }, "＋ 新建 API 配置"))
      ),
      ...api.profiles.length ? [section("用哪个", row("手机里的内容都用", allSel), perFeature)] : [],
      section(
        "用量",
        h("p", { class: "sp-set-note" }, `今天一共调用模型 ${feats.reduce((n, f) => n + usageOn(s.usage, f.key).calls, 0)} 次；最近 7 天 ${usageRecent(s.usage).calls} 次、来回约 ${fmtChars(usageRecent(s.usage).chars)}（字数包括发过去的设定和记录）。统计只在这台设备上，所有聊天合计。`),
        ...feats.map((f) => {
          const u = usageOn(s.usage, f.key);
          return row(
            f.label,
            select(
              [{ label: "不限", value: "0" }, ...[10, 20, 50, 100, 200].map((n) => ({ label: `每天最多 ${n} 次`, value: String(n) }))],
              () => String(s.usageLimit?.[f.key] ?? 0),
              (v) => (s.usageLimit ??= {}, s.usageLimit[f.key] = Number(v), saveSettings())
            ),
            `今天 ${u.calls} 次 · 约 ${fmtChars(u.chars)}`
          );
        }),
        h("p", { class: "sp-set-note" }, "到了上限，这个功能当天就不再调用模型（会提示），第二天自动恢复。最费额度的通常是广场、商店和电话。")
      ),
      section(
        "网络图片",
        row("商品用网上的图", toggle(() => s.webImages, (v) => s.webImages = v), "从 Openverse / 维基共享资源搜开放授权的图片，只是“差不多的样子”；搜索词会发给这些网站"),
        h("p", { class: "sp-set-note" }, "找到的图会存进素材库（标明来源），不喜欢可以在商品页点“换一张”或换成自己上传的。")
      )
    ];
  };
  const dataSections = () => {
    const usage = h("span", { class: "sp-cell-val" }, "计算中…");
    void storageUsage().then((u) => usage.textContent = u);
    return [
      h("div", { class: "sp-cells sp-grouped sp-flush" }, h("button", { class: "sp-cell sp-cell-row", onclick: () => phone.openDetail(pane, libraryView) }, h("span", { class: "sp-cell-text" }, "素材库"), h("span", { class: "sp-cell-val" }, "所有上传的图片"), h("span", { class: "sp-chev" }, icon("chevron", 15)))),
      section("本机占用", h("div", { class: "sp-set-row" }, h("span", { class: "sp-set-label" }, "图片和书架"), usage)),
      section(
        "东西都存在哪",
        ...DATA_NOTES.map(([k, v]) => h("div", { class: "sp-set-row sp-data-row" }, h("span", { class: "sp-set-label" }, k, h("small", null, v))))
      )
    ];
  };
  const refresh = () => {
    const themeCards = h(
      "div",
      { class: "sp-theme-cards" },
      FAMILIES.map(
        (f) => h(
          "button",
          {
            class: `sp-theme-card${t.family === f.id ? " sp-on" : ""}`,
            "aria-pressed": String(t.family === f.id),
            onclick: () => {
              Object.assign(t, structuredClone(f.apply));
              changed();
              refresh();
            }
          },
          h(
            "span",
            { class: "sp-theme-prev", style: { backgroundImage: String(f.apply.wallpaper) } },
            h(
              "span",
              { class: "sp-theme-mini", dataset: { family: f.id } },
              ...[0, 1, 2, 3].map(
                (i) => f.apply.palette ? h("i", { style: { background: i === 0 || f.apply.iconStyle === "solid" ? String(f.apply.accent) : f.apply.palette.icon, boxShadow: `inset 0 0 0 0.5px ${f.apply.palette.line}`, borderRadius: f.apply.corner === "round" ? "8px" : f.apply.corner === "square" ? "3px" : "6px" } }) : h("i")
              )
            )
          ),
          h("span", { class: "sp-theme-name" }, f.label),
          h("span", { class: "sp-theme-desc" }, f.desc)
        )
      )
    );
    const chatSection = section(
      "消息",
      row("新消息横幅", toggle(() => s.banners, (v) => s.banners = v)),
      row("回车发送", toggle(() => s.enterToSend, (v) => s.enterToSend = v), "关闭后用 Ctrl+回车发送"),
      row(
        "对方什么时候回复",
        select(
          [
            { label: "停顿后自动回复", value: "auto" },
            { label: "手动（点按钮才回）", value: "manual" },
            { label: "跟正文一起", value: "story" }
          ],
          () => s.autoReply ? s.replyMode : "manual",
          (v) => (s.replyMode = v, s.autoReply = true, refresh())
        ),
        "自动：停顿后请求一次，连发几句会合并；手动：说完点“让对方回复”，最省额度；跟正文一起：不单独调用，下一段正文后统一回复"
      ),
      ...s.replyMode === "auto" && s.autoReply ? [row("停顿多久后回复", slider(2, 30, 1, () => s.replyDelay || 6, (v) => s.replyDelay = v, " 秒"), "在这段时间里接着打字不会被打断")] : [],
      h("p", { class: "sp-set-note" }, "每个会话也可以单独设置：会话右上角“···”→ 回复方式。")
    );
    if (scope === "chat") {
      body.replaceChildren(chatPreview(), h("p", { class: "sp-set-note sp-set-cross" }, "这里只管聊天：背景、气泡、表情、通知和回复方式。手机的外观、主题、手机壳、API 在主屏幕的「设置」里。"), section(
        "聊天背景",
        colorRow("背景颜色", () => t.chatBgColor, (v) => t.chatBgColor = v, ["#ffffff", "#f2f2f7", "#fdf6ec", "#eef6f0", "#1c1c1e"]),
        row("背景透明度", slider(0, 100, 1, () => t.chatBgTransparency, (v) => t.chatBgTransparency = v, "%"), "透出壁纸"),
        imageRow("背景图片", "chatbg", () => t.chatBgImage, (v) => t.chatBgImage = v, "单个会话可在会话菜单里单独设置"),
        ...t.chatBgImage ? [row("背景压暗", slider(0, 60, 1, () => t.chatBgDim, (v) => t.chatBgDim = v, "%"), "让文字更清楚")] : []
      ), section(
        "聊天气泡",
        h(
          "div",
          { class: "sp-set-row sp-set-block" },
          h("span", { class: "sp-set-label" }, "一键样式"),
          h(
            "div",
            { class: "sp-preset-grid" },
            CHAT_PRESETS.map(
              (p) => h(
                "button",
                { class: "sp-preset", title: p.label, onclick: (e) => (e.preventDefault(), Object.assign(t, structuredClone(p.apply)), changed(), refresh()) },
                h(
                  "span",
                  { class: "sp-preset-prev", style: { background: p.apply.chatBgColor ?? "var(--sp-bg2)" } },
                  h("i", { style: { background: p.apply.other?.bg ?? "#fff", borderRadius: `${Math.min(8, p.apply.bubbleRadius ?? 8)}px` } }),
                  h("i", { style: { background: p.apply.mine?.bg ?? "#000", borderRadius: `${Math.min(8, p.apply.bubbleRadius ?? 8)}px` } })
                ),
                h("span", null, p.label)
              )
            )
          )
        ),
        preview2,
        row("私聊显示双方头像", toggle(() => t.showAvatars, (v) => (t.showAvatars = v, refresh()))),
        ...bubbleRows("我的", t.mine),
        imageRow("我的气泡图片", "bubble", () => t.mineImage, (v) => t.mineImage = v, "上传后代替颜色"),
        ...bubbleRows("对方", t.other),
        imageRow("对方气泡图片", "bubble", () => t.otherImage, (v) => t.otherImage = v),
        ...t.mineImage || t.otherImage ? [
          row("图片边角保护", slider(4, 40, 1, () => t.bubbleSlice, (v) => t.bubbleSlice = v, "px"), "边角这一圈不会被拉伸变形"),
          row("图片中间部分", select([{ label: "拉伸", value: "stretch" }, { label: "平铺", value: "repeat" }], () => t.bubbleImageRepeat ? "repeat" : "stretch", (v) => t.bubbleImageRepeat = v === "repeat"))
        ] : [],
        row("圆角", slider(0, 28, 1, () => t.bubbleRadius, (v) => t.bubbleRadius = v, "px")),
        row("字号", slider(12, 22, 1, () => t.bubbleFontSize, (v) => t.bubbleFontSize = v, "px")),
        row("最大宽度", slider(50, 90, 1, () => t.bubbleMaxWidth, (v) => t.bubbleMaxWidth = v, "%")),
        row("内边距", slider(4, 16, 1, () => t.bubblePadding, (v) => t.bubblePadding = v, "px"))
      ), stickerSection(), chatSection);
      return;
    }
    const P = page;
    switch (P) {
      case "look":
        body.replaceChildren(
          outfitSection(),
          section("主题", h("div", { class: "sp-set-row sp-set-block" }, themeCards), h("p", { class: "sp-set-note" }, "主题会一起换掉图标、配色、气泡、壁纸、手机壳和收起按钮；之后仍可在下面单独调整。")),
          section(
            "整体风格",
            row("深色模式", toggle(() => t.dark, (v) => t.dark = v)),
            colorRow("主题色", () => t.accent, (v) => t.accent = v, ACCENTS, "按钮、链接、名字的颜色"),
            colorRow("金额颜色", () => t.money, (v) => t.money = v, ["#ff9500", "#fa9d3b", "#ff3b30", "#34c759"], "转账卡片、收入")
          ),
          ...lookSections(),
          section("壁纸", h("div", { class: "sp-set-row" }, swatches(WALLPAPERS.map((w) => w.value), (v) => (t.wallpaper = v, t.wallpaperImage = null), "bg")), imageRow("壁纸图片", "wallpaper", () => t.wallpaperImage, (v) => t.wallpaperImage = v, "从素材库选，或上传自己的图片")),
          section("字体", row("手机字体", select(FONTS, () => t.font, (v) => t.font = v), "系统里没有的字体会自动用备用字体"))
        );
        return;
      case "case":
        body.replaceChildren(
          sysPreview(),
          section(
            "机身",
            colorRow("机身颜色", () => t.bodyColor, (v) => t.bodyColor = v, BODY_COLORS, "不装壳或透明壳时最明显")
          ),
          section(
            "手机壳",
            row(
              "款式",
              select(
                [
                  { label: "不装壳", value: "none" },
                  { label: "液态硅胶", value: "solid" },
                  { label: "磨砂硬壳", value: "frosted" },
                  { label: "透明壳", value: "clear" },
                  { label: "皮革", value: "leather" },
                  { label: "布纹", value: "fabric" },
                  { label: "毛绒大壳", value: "plush" },
                  { label: "软胶卡通壳", value: "jelly" }
                ],
                () => t.caseStyle,
                (v) => {
                  t.caseStyle = v;
                  if ((v === "plush" || v === "jelly") && t.caseThickness < 18) t.caseThickness = 20;
                  if (v !== "plush" && v !== "jelly" && t.caseThickness > 16) t.caseThickness = 10;
                  if (v === "clear" && t.caseTransparency < 40) t.caseTransparency = 70;
                  if (v !== "clear" && t.caseTransparency === 70) t.caseTransparency = 0;
                  refresh();
                }
              )
            ),
            ...t.caseStyle === "none" ? [] : [
              colorRow("壳的颜色", () => t.caseColor, (v) => t.caseColor = v, CASE_COLORS),
              row("透明度", slider(0, 100, 1, () => t.caseTransparency, (v) => t.caseTransparency = v, "%"), "0% 不透明，100% 全透明"),
              row("厚度", slider(4, 30, 1, () => t.caseThickness, (v) => t.caseThickness = v, "px")),
              imageRow("背面图片", "back", () => t.backImage, (v) => t.backImage = v, "上传一整张手机壳背面的照片（比如网上看中的公仔壳），翻面时显示它")
            ]
          )
        );
        return;
      case "deco":
        body.replaceChildren(
          sysPreview(),
          ...t.caseStyle === "none" ? [h("p", { class: "sp-set-note" }, "公仔造型、耳朵和大头要装手机壳才有。先在“机身与手机壳”里选一个壳。")] : [],
          ...t.caseStyle === "none" ? [] : [
            section(
              "公仔与耳朵",
              row(
                "公仔造型",
                select(
                  CASE_CHARACTERS,
                  () => t.caseCharacter ?? "none",
                  (v) => {
                    t.caseCharacter = v;
                    const c = CASE_CHARACTERS.find((x) => x.value === v);
                    if (c && v !== "none") t.caseEars = c.ears;
                    refresh();
                  }
                ),
                "立体公仔在手机背面：点控制条的“翻面”或收起成摆件时能看到；配毛绒大壳、软胶壳最像"
              ),
              row(
                "耳朵",
                select(
                  [
                    { label: "无", value: "none" },
                    { label: "小熊耳", value: "bear" },
                    { label: "垂耳（小狗）", value: "dog" },
                    { label: "猫耳", value: "cat" },
                    { label: "兔耳", value: "bunny" },
                    { label: "青蛙眼", value: "frog" },
                    { label: "羊角卷", value: "sheep" }
                  ],
                  () => t.caseEars,
                  (v) => (t.caseEars = v, refresh())
                )
              ),
              ...t.caseEars !== "none" ? [row("耳朵大小", slider(40, 220, 5, () => Math.round((t.earScale || 1) * 100), (v) => t.earScale = v / 100, "%"), "100% ≈ 流行毛绒壳的比例")] : [],
              row("正面公仔大头", toggle(() => t.plushHead, (v) => t.plushHead = v), "正面壳顶再露出一颗带脸的脑袋"),
              row("小尾巴", toggle(() => t.plushTail, (v) => t.plushTail = v)),
              imageRow("耳朵图片", "ear", () => t.earImage, (v) => (t.earImage = v, v && t.caseEars === "none" && (t.caseEars = "bear")), "用自己找的图代替画的耳朵：上传左耳，右耳自动镜像。透明底 PNG 最好"),
              imageRow("公仔头图片", "head", () => t.headImage, (v) => (t.headImage = v, v && (t.plushHead = true)), "用自己的图代替画的大头，图片底部会被壳挡住一点")
            )
          ],
          section(
            "挂饰（链子、挂绳）",
            row("款式", select(CHARMS, () => t.charm, (v) => (t.charm = v, refresh()))),
            imageRow("挂饰图片", "charm", () => t.charmImage, (v) => t.charmImage = v, "上传自己的挂饰图（竖长、透明底最好），会代替上面的款式"),
            ...t.charm === "none" ? [] : [colorRow("挂饰颜色", () => t.charmColor, (v) => t.charmColor = v, ["#ff8fab", "#c89f7f", "#ffd166", "#8ecae6", "#b8b8ff"])]
          )
        );
        return;
      case "place":
        body.replaceChildren(
          section(
            "位置与大小",
            row("自动适配窗口", toggle(() => s.scale === 0, (v) => s.scale = v ? 0 : Math.round(phone.scale() * 100) / 100)),
            row(
              "收起后",
              select(
                [
                  { label: "缩小成摆件", value: "decor" },
                  { label: "只留小图标", value: "icon" }
                ],
                () => s.idle,
                (v) => (s.idle = v, refresh())
              ),
              "摆件：收起后手机缩小显示锁屏，带壳和挂饰，可以拖动，点一下打开"
            ),
            ...s.idle === "decor" ? [row("摆件显示背面", toggle(() => s.decorBack, (v) => s.decorBack = v), "收起时露出手机背面和公仔壳，点一下翻过来打开")] : [],
            ...s.idle === "decor" ? [row("摆件大小", slider(18, 80, 1, () => Math.round((s.decorScale || 0.32) * 100), (v) => s.decorScale = v / 100, "%"), "收起时也可以拖摆件右下角的小角")] : [],
            row("缩放", slider(35, 120, 1, () => Math.round(phone.scale() * 100), (v) => s.scale = v / 100, "%"), "也可以拖手机右下角的小角来调"),
            h("button", { class: "sp-cell", onclick: () => phone.resetPosition() }, icon("reset", 18), " 复位位置和大小")
          )
        );
        return;
      case "time":
        body.replaceChildren(timeSection());
        return;
      case "model":
        body.replaceChildren(
          section(
            "正文与自动更新",
            row(
              "正文后自动更新",
              select(
                [
                  { label: "智能（推荐）", value: "smart" },
                  { label: "仅正文提到手机时", value: "mention" },
                  { label: "每轮都检查", value: "always" },
                  { label: "关闭", value: "off" }
                ],
                () => s.autoUpdate,
                (v) => (s.autoUpdate = v, refresh())
              ),
              "智能：提到手机、时间推进或每隔几轮检查一次，人物会按人设主动发消息、发圈。每次检查调用一次模型"
            ),
            ...s.autoUpdate === "smart" ? [row("最多隔几轮检查一次", slider(1, 10, 1, () => s.updateEvery, (v) => s.updateEvery = v, " 轮"))] : [],
            row("把手机内容提供给正文", toggle(() => s.inject, (v) => s.inject = v)),
            row("正文显示手机卡片", toggle(() => s.receipts, (v) => s.receipts = v)),
            row("保存后回读确认", toggle(() => s.verifySave, (v) => s.verifySave = v), "更可靠，聊天很长时会稍慢")
          ),
          ...modelSections()
        );
        return;
      case "apps":
        body.replaceChildren(
          section(
            "主屏幕",
            h("p", { class: "sp-set-note" }, "长按（或右键）主屏幕上的任意图标进入编辑：拖动图标排序，也可以拖进或拖出底部的 Dock（最多 5 个）；点图标可以改名字、换图标或图片、改颜色、隐藏。"),
            ...s.home.hidden.map((id) => {
              const a = allApps().find((x) => x.id === id);
              return a ? row(`已隐藏：${a.name}`, h("button", { class: "sp-btn-small", onclick: () => (s.home.hidden = s.home.hidden.filter((x) => x !== id), saveSettings(), phone.app.emit(), refresh()) }, "显示")) : h("span");
            }),
            h(
              "button",
              {
                class: "sp-cell",
                onclick: () => {
                  if (!confirm("恢复默认的图标顺序和 Dock？（自己改的名字和图标会保留）")) return;
                  s.home.grid = [];
                  s.home.dock = [];
                  s.home.hidden = [];
                  saveSettings();
                  phone.app.emit();
                  refresh();
                }
              },
              icon("reset", 16),
              " 恢复默认排列"
            )
          ),
          section(
            "App 与锁屏",
            row("显示约会 App", toggle(() => s.datingApp, (v) => s.datingApp = v), "匿名交友（像 Tinder），只给 18 岁以上用；只有你知道你在用"),
            row("打开时显示锁屏", toggle(() => s.lockScreen, (v) => s.lockScreen = v))
          ),
          h("p", { class: "sp-set-note" }, "聊天背景、气泡、表情和消息通知在 消息 → 我 → 消息设置 里；广场的隐私和通知在 广场 → 我 → 设置与隐私 里。")
        );
        return;
      case "data":
        body.replaceChildren(...dataSections());
        return;
    }
    body.replaceChildren(
      systemPreview(),
      h("p", { class: "sp-set-note sp-set-cross" }, "这里管手机本身。聊天背景、气泡、表情、通知和回复方式在 消息 → 我 → 消息设置。"),
      ...CATS.map(
        (group) => h(
          "div",
          { class: "sp-cells sp-grouped" },
          group.map(
            (c) => h(
              "button",
              { class: "sp-cell sp-cell-row sp-set-cat", dataset: { cat: c.id }, onclick: () => openPage(c.id) },
              h("span", { class: "sp-set-cat-ic", style: { background: c.color } }, icon(c.glyph, 16)),
              h("span", { class: "sp-cell-text" }, c.label),
              h("span", { class: "sp-cell-val" }, c.hint),
              h("span", { class: "sp-chev" }, icon("chevron", 15))
            )
          )
        )
      ),
      h(
        "button",
        {
          class: "sp-cell sp-danger",
          onclick: () => {
            if (!confirm("把外观恢复为默认？（不影响聊天记录）")) return;
            s.theme = structuredClone(DEFAULT_THEME);
            changed();
            back();
          }
        },
        "恢复默认外观"
      )
    );
  };
  refresh();
  if (side) openPage("look");
  void current;
  const title = page ? CATS.flat().find((c) => c.id === page).label : scope === "chat" ? "消息设置" : "设置";
  const header = h("header", { class: "sp-nav" }, phone.backButton(pane), h("div", { class: "sp-nav-title" }, title), h("div", { class: "sp-nav-right" }));
  if (side) {
    const el3 = h("div", { class: "sp-app-screen sp-two-col sp-set-wide" }, h("div", { class: "sp-master" }, header, body), side.el);
    return { el: el3, update: () => side.update(), destroy: () => side.destroy(), showDetail: (f) => side.open(f), get detailFactory() {
      return side.top()?.factory;
    } };
  }
  const el2 = h("div", { class: "sp-app-screen" }, header, body);
  return { el: el2, ...page === "model" || page === "apps" ? { update: () => refresh() } : {} };
}
function apiEditView(id) {
  return (phone) => {
    const back = phone.backFn(phone.creating);
    const api = normalizeApi(phone.settings.api);
    const orig = id ? api.profiles.find((p) => p.id === id) : void 0;
    const draft = orig ? structuredClone(orig) : { id: `p_${Date.now().toString(36)}`, name: `API ${api.profiles.length + 1}`, url: "", key: "", model: "", models: [] };
    let dirty = false;
    const field = (label, key, ph, type = "text") => {
      const el3 = h("input", { class: "sp-field", type, placeholder: ph, value: draft[key], autocomplete: "off" });
      el3.addEventListener("input", () => {
        draft[key] = el3.value.trim();
        dirty = true;
        status.textContent = "有改动，还没保存";
      });
      return h("label", { class: "sp-label" }, label, el3);
    };
    const status = h("div", { class: "sp-hint sp-api-status" }, orig ? "已保存" : "新配置，填好后点保存");
    const modelBox = h("div", { class: "sp-api-models" });
    const drawModels = () => {
      const manual = h("input", { class: "sp-field", placeholder: "或者手动填写模型名", value: draft.models.includes(draft.model) ? "" : draft.model });
      manual.addEventListener("input", () => {
        draft.model = manual.value.trim();
        dirty = true;
        status.textContent = "有改动，还没保存";
      });
      const sel = draft.models.length ? h(
        "select",
        { class: "sp-set-select sp-api-select" },
        h("option", { value: "" }, `选择模型（共 ${draft.models.length} 个）`),
        draft.models.map((m) => h("option", { value: m, selected: m === draft.model }, m))
      ) : null;
      sel?.addEventListener("change", () => {
        draft.model = sel.value;
        manual.value = "";
        dirty = true;
        status.textContent = "有改动，还没保存";
      });
      modelBox.replaceChildren(
        h(
          "div",
          { class: "sp-api-row" },
          h(
            "button",
            {
              class: "sp-btn-small",
              onclick: async (e) => {
                const b = e.currentTarget;
                b.textContent = "获取中…";
                try {
                  draft.models = await fetchModels(draft);
                  dirty = true;
                  status.textContent = `获取到 ${draft.models.length} 个模型，选一个后点保存`;
                  drawModels();
                } catch (err) {
                  status.textContent = err.message;
                  b.textContent = "获取模型列表";
                }
              }
            },
            "获取模型列表"
          ),
          sel
        ),
        manual
      );
    };
    drawModels();
    const save = () => {
      if (!draft.url) return phone.toast("先填地址");
      const i = api.profiles.findIndex((p) => p.id === draft.id);
      if (i >= 0) api.profiles[i] = draft;
      else api.profiles.push(draft);
      saveSettings();
      dirty = false;
      status.textContent = "已保存";
      phone.toast("已保存");
      phone.app.emit();
    };
    const el2 = h(
      "div",
      { class: "sp-app-screen" },
      nav(phone, orig ? "编辑 API" : "新建 API", h("button", { class: "sp-nav-text", onclick: save }, "保存")),
      h(
        "div",
        { class: "sp-app-body sp-form sp-api-edit" },
        field("名称", "name", "例如：DeepSeek / 便宜的小模型"),
        field("地址", "url", "https://api.example.com/v1"),
        field("密钥", "key", "sk-…", "password"),
        h("div", { class: "sp-label" }, "模型"),
        modelBox,
        status,
        h(
          "div",
          { class: "sp-api-row" },
          h("button", { class: "sp-btn-primary", onclick: save }, "保存"),
          h(
            "button",
            {
              class: "sp-btn-plain",
              onclick: async () => {
                status.textContent = "测试中…";
                status.textContent = await testProfile(draft);
              }
            },
            "测试连接"
          )
        ),
        h("p", { class: "sp-hint" }, "密钥明文保存在酒馆的扩展设置里，共享的酒馆请不要填。有的服务商不允许浏览器直接调用（跨域），测试连接会告诉你。"),
        orig ? h(
          "button",
          {
            class: "sp-cell sp-danger",
            onclick: () => {
              if (!confirm(`删除「${orig.name}」？用它的功能会改回酒馆主 API。`)) return;
              api.profiles = api.profiles.filter((p) => p.id !== orig.id);
              normalizeApi(api);
              saveSettings();
              phone.app.emit();
              back();
            }
          },
          "删除这套配置"
        ) : null
      )
    );
    return { el: el2, destroy: () => void (dirty && phone.toast("改动没有保存")) };
  };
}

// src/ui/chat-view.ts
var draftKey = (key) => `stphone:draft:${chatKey()}:${key}`;
function loadDraft(key) {
  try {
    return localStorage.getItem(draftKey(key)) ?? "";
  } catch {
    return "";
  }
}
function saveDraft(key, text) {
  try {
    if (text) localStorage.setItem(draftKey(key), text);
    else localStorage.removeItem(draftKey(key));
  } catch {
  }
}
function chatView3(personId) {
  return convView({ kind: "dm", id: personId });
}
function groupChatView(groupId) {
  return convView({ kind: "group", id: groupId });
}
function popMenu(phone, pane, anchor, items) {
  pane.el.querySelector(".sp-pop")?.remove();
  if (!items.length) return;
  const s = phone.scale();
  const r = anchor.getBoundingClientRect();
  const pr = pane.el.getBoundingClientRect();
  const x = (r.left + r.width / 2 - pr.left) / s;
  const top = (r.top - pr.top) / s;
  const below = top < 110;
  const pop = h(
    "div",
    { class: `sp-pop${below ? " sp-pop-below" : ""}`, role: "menu" },
    items.map(
      (it) => h(
        "button",
        {
          role: "menuitem",
          class: it.danger ? "sp-danger" : "",
          onclick: (e) => {
            e.stopPropagation();
            pop.remove();
            it.run();
          }
        },
        icon(it.glyph, 18),
        h("span", null, it.label)
      )
    )
  );
  const width = pane.el.clientWidth;
  const w = Math.min(items.length * 54 + 12, width - 16);
  pop.style.left = `${Math.max(8, Math.min(width - w - 8, x - w / 2))}px`;
  pop.style.width = `${w}px`;
  pop.style.top = below ? `${top + r.height / s + 8}px` : `${top - 8}px`;
  pane.el.append(pop);
  const close = (e) => {
    if (pop.contains(e.target)) return;
    pop.remove();
    pane.el.removeEventListener("pointerdown", close, true);
  };
  setTimeout(() => pane.el.addEventListener("pointerdown", close, true));
}
function onLongPress(el2, fn) {
  let timer;
  let start2 = null;
  let fired = false;
  const cancel = () => {
    clearTimeout(timer);
    start2 = null;
  };
  el2.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    fired = false;
    start2 = { x: e.clientX, y: e.clientY };
    timer = setTimeout(() => {
      fired = true;
      fn();
    }, 450);
  });
  el2.addEventListener("pointermove", (e) => {
    if (start2 && Math.hypot(e.clientX - start2.x, e.clientY - start2.y) > 8) cancel();
  });
  el2.addEventListener("pointerup", cancel);
  el2.addEventListener("pointerleave", cancel);
  el2.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    cancel();
    fn();
  });
  el2.addEventListener(
    "click",
    (e) => {
      if (fired) {
        e.stopPropagation();
        e.preventDefault();
        fired = false;
      }
    },
    true
  );
}
function convView(ref) {
  return (phone) => {
    const pane = phone.creating;
    const back = phone.backFn(pane);
    const app = phone.app;
    const isGroup = ref.kind === "group";
    const where = isGroup ? { group: ref.id } : { dm: ref.id };
    const convId = isGroup ? groupConvId(ref.id) : dmConvId(ref.id);
    const title = h("button", { class: "sp-nav-title sp-nav-title-btn", onclick: () => openInfo() });
    const typing = h("div", { class: "sp-typing sp-hidden" }, isGroup ? "有人正在输入…" : "对方正在输入…");
    const list = h("div", { class: "sp-msgs", role: "log", "aria-live": "polite" });
    const newPill = h("button", { class: "sp-newpill sp-hidden", onclick: () => scrollBottom(true) }, "有新消息 ↓");
    const input = h("textarea", { class: "sp-input", rows: 1, placeholder: "", "aria-label": "输入消息" });
    input.value = loadDraft(convId);
    const sendBtn = h("button", { class: "sp-send", "aria-label": "发送" }, "发送");
    const plusBtn = h("button", { class: "sp-round-btn sp-plus", "aria-label": "更多功能", "aria-expanded": "false" }, icon("plus", 20));
    const smileBtn = h("button", { class: "sp-round-btn", "aria-label": "表情", "aria-expanded": "false" }, icon("smile", 21));
    const voiceBtn = h("button", { class: "sp-round-btn", "aria-label": "语音", title: "切换语音消息（发送后显示为语音，内容作为转写）" }, icon("mic", 20));
    const note = h("div", { class: "sp-blocked sp-hidden" });
    const menu = h("div", { class: "sp-menu sp-hidden", role: "menu" });
    const replyBar = h("div", { class: "sp-replybar sp-hidden" });
    let replyTo;
    let voiceMode = false;
    const openVoice = /* @__PURE__ */ new Set();
    const toolBtn = (glyph, label, run) => h("button", { class: "sp-tool", onclick: () => (togglePanel(null), run()) }, h("span", { class: "sp-tool-ic" }, icon(glyph, 24)), label);
    const tools = h(
      "div",
      { class: "sp-tools sp-hidden" },
      toolBtn("photo", "图片", () => void sendImage()),
      toolBtn("location", "位置", () => void sendLocation()),
      toolBtn("redpacket", "红包", () => pane.push(redPacketComposeView(where))),
      isGroup ? null : toolBtn("wallet", "转账", () => pane.push(transferView(ref.id))),
      toolBtn("link", "链接", () => void shareLink()),
      toolBtn("hand", "拍一拍", () => void patSomeone())
    );
    const stickerPanel = h("div", { class: "sp-sticker-panel sp-hidden" });
    const wrap = h("div", { class: "sp-msgs-wrap sp-chat-bg" }, list, newPill);
    const composer = h("div", { class: "sp-composer" }, voiceBtn, input, smileBtn, plusBtn, sendBtn);
    const askBar = h("div", { class: "sp-askbar sp-hidden" });
    let selecting = null;
    const selectBar = h("div", { class: "sp-selectbar sp-hidden" });
    const renderSelectBar = () => {
      selectBar.classList.toggle("sp-hidden", !selecting);
      composer.classList.toggle("sp-hidden", !!selecting);
      if (!selecting) return;
      selectBar.replaceChildren(
        h("button", { class: "sp-btn-plain", onclick: () => exitSelect() }, "取消"),
        h("span", { class: "sp-selectbar-n" }, `已选 ${selecting.size} 条`),
        h("button", { class: "sp-mini-btn sp-solid", disabled: !selecting.size, onclick: () => forwardSelected() }, "合并转发")
      );
    };
    const exitSelect = () => {
      selecting = null;
      el2.classList.remove("sp-selecting");
      rendered.clear();
      renderSelectBar();
      update();
    };
    const el2 = h(
      "div",
      { class: "sp-app-screen sp-chat" },
      nav(phone, title, h("button", { class: "sp-nav-btn", title: "刷新这个会话（调用一次模型）", "aria-label": "刷新", onclick: () => doRefresh() }, icon("refresh")), h("button", { class: "sp-nav-btn", "aria-label": "更多", onclick: () => toggleMenu() }, icon("more"))),
      menu,
      wrap,
      typing,
      note,
      replyBar,
      askBar,
      composer,
      selectBar,
      tools,
      stickerPanel
    );
    const openInfo = () => {
      if (isGroup) pane.push(groupInfoView(ref.id));
      else phone.openDetail(pane, phone.personViewFactory(ref.id));
    };
    const openProfile = (actor) => {
      if (actor === "user") phone.meViewFactory && pane.push(phone.meViewFactory);
      else if (phone.personViewFactory) pane.push(phone.personViewFactory(actor));
    };
    const bgKey = `${chatKey()}|${convId}`;
    const applyConvBg = async () => {
      const id = phone.settings.convBgs[bgKey];
      const url = id ? await imageUrl(id) : null;
      if (url) wrap.style.setProperty("--sp-chat-img", `url("${url}")`);
      else wrap.style.removeProperty("--sp-chat-img");
    };
    void applyConvBg();
    let rendered = /* @__PURE__ */ new Map();
    let atBottom = true;
    let composing = false;
    const scrollBottom = (smooth = false) => {
      list.scrollTo({ top: list.scrollHeight, behavior: smooth ? "smooth" : "auto" });
      newPill.classList.add("sp-hidden");
    };
    list.addEventListener("scroll", () => {
      atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
      if (atBottom) newPill.classList.add("sp-hidden");
    });
    const transferCard = (m) => {
      const s = app.state;
      const cur2 = walletState(s, app.chat()).currency;
      const t = m.transfer;
      const line = m.status === "needs_info" ? "待你确认" : !t ? "" : t.status === "pending" ? m.text || (m.mine ? "你发起了一笔转账" : "请收款") : t.status === "accepted" ? m.mine ? "已被接收" : "已收款" : m.mine ? "已被退还" : "已退还";
      const done = t && t.status !== "pending";
      const card3 = h(
        "button",
        { class: `sp-transfer${done ? " sp-done" : ""}`, "aria-label": `转账 ${formatMoney(t?.amount ?? m.amount ?? 0, cur2)}，${line}`, onclick: () => t && pane.push(transferDetailView(t.id)) },
        h(
          "div",
          { class: "sp-transfer-top" },
          h("span", { class: "sp-transfer-ic" }, icon(done ? t?.status === "accepted" ? "check" : "undo" : "exchange", 22)),
          h("div", { class: "sp-transfer-txt" }, h("div", { class: "sp-transfer-amt" }, formatMoney(t?.amount ?? m.amount ?? 0, cur2)), h("div", { class: "sp-transfer-note" }, line))
        ),
        h("div", { class: "sp-transfer-foot" }, "转账")
      );
      const actions = [];
      if (m.status === "needs_info" && m.mine)
        actions.push(
          h("span", null, m.reason ?? "需要确认"),
          h("button", { onclick: () => void app.confirmTransfer(m.eventId).then((r) => !r.ok && phone.toast(r.reason)) }, "确认转账"),
          h("button", { onclick: () => void app.discardPending(m.eventId) }, "不转")
        );
      return { card: card3, extra: actions.length ? h("div", { class: "sp-pending-bar" }, actions) : null };
    };
    const packetCard = (m) => {
      const p = m.packet;
      const mineGrab = p?.grabs.find((g) => g.actor === "user");
      const finished = !!p && p.grabs.length >= p.shares.length;
      const status = mineGrab ? "已领取" : finished ? p.to ? "已被领取" : "已被领完" : "";
      return h(
        "button",
        { class: `sp-packet${status ? " sp-done" : ""}`, "aria-label": `红包：${m.text}${status ? `，${status}` : ""}`, onclick: () => p && openPacket(p.id) },
        h("div", { class: "sp-packet-top" }, h("span", { class: "sp-packet-ic" }, icon("redpacket", 22)), h("div", { class: "sp-packet-txt" }, h("div", { class: "sp-packet-note" }, m.text || "恭喜发财，大吉大利"), status ? h("div", { class: "sp-packet-st" }, status) : null)),
        h("div", { class: "sp-packet-foot" }, p?.mode === "lucky" ? "拼手气红包" : "红包")
      );
    };
    const stickerEl = (m) => {
      const glyph = builtinGlyph(m.sticker);
      if (glyph) return h("div", { class: "sp-sticker", title: m.text }, glyph);
      if (m.sticker) {
        const box = h("div", { class: "sp-sticker sp-sticker-img", title: m.text });
        void imageUrl(m.sticker).then((u) => {
          if (u) box.style.backgroundImage = `url("${u}")`;
          else box.replaceChildren(h("span", { class: "sp-sticker-text" }, `[${m.text}]`));
        });
        return box;
      }
      return h("div", { class: "sp-sticker sp-sticker-text" }, `[表情] ${m.text}`);
    };
    const voiceEl = (m) => {
      const d = m.duration ?? 1;
      const open = openVoice.has(m.eventId);
      const b = h(
        "div",
        { class: "sp-bubble sp-voice", style: { width: `${Math.min(220, 70 + d * 4)}px` }, tabindex: 0, title: "点按显示/隐藏文字" },
        h("span", { class: "sp-voice-wave" }, icon("wave", 18)),
        h("span", null, `${d}″`)
      );
      b.addEventListener("click", () => {
        if (openVoice.has(m.eventId)) openVoice.delete(m.eventId);
        else openVoice.add(m.eventId);
        rendered.clear();
        update();
      });
      return h("div", { class: "sp-voice-wrap" }, b, open ? h("div", { class: "sp-voice-text" }, m.text) : null);
    };
    const locationEl = (m) => h("div", { class: "sp-loc" }, h("div", { class: "sp-loc-head" }, h("div", { class: "sp-loc-title" }, m.text), h("div", { class: "sp-loc-sub" }, "位置")), h("div", { class: "sp-loc-map" }, h("span", { class: "sp-loc-pin" }, icon("location", 22))));
    const sameRun = (x, y) => !!x && !!y && x.kind !== "system" && y.kind !== "system" && x.actor === y.actor;
    const avatarBtn = (s, actor) => {
      const b = h("button", { class: "sp-msg-avbtn", "aria-label": `${displayName(s, actor)}的资料（双击拍一拍）` }, pav(s, actor, 38));
      let t;
      b.addEventListener("click", () => {
        clearTimeout(t);
        t = setTimeout(() => openProfile(actor), 260);
      });
      b.addEventListener("dblclick", () => {
        clearTimeout(t);
        void doPat(actor);
      });
      return b;
    };
    const bubble = (m, prev, next) => {
      const s = app.state;
      if (m.kind === "system") {
        const line = h("div", { class: "sp-sysmsg" }, m.text);
        if (m.recalledText)
          line.append(
            h(
              "button",
              {
                class: "sp-sys-link",
                onclick: () => {
                  input.value = m.recalledText ?? "";
                  autosize();
                  input.focus();
                }
              },
              "重新编辑"
            )
          );
        return line;
      }
      const runCls = `${sameRun(prev, m) ? "" : " sp-run-first"}${sameRun(m, next) ? "" : " sp-run-last"}`;
      const pending = m.status === "needs_info";
      const avatars = isGroup || phone.settings.theme.showAvatars;
      const firstOfRun = !sameRun(prev, m);
      let body;
      let extra = null;
      let flat = false;
      if (m.kind === "transfer") {
        const t = transferCard(m);
        body = t.card;
        extra = t.extra;
        flat = true;
      } else if (m.kind === "redpacket") {
        body = packetCard(m);
        flat = true;
      } else if (m.kind === "sticker") {
        body = stickerEl(m);
        flat = true;
      } else if (m.kind === "location") {
        body = locationEl(m);
        flat = true;
      } else if (m.kind === "share" && m.share) {
        const sh = m.share;
        body = shareCard(sh, () => pane.push(shareDetailView(sh)));
        flat = true;
      } else if (m.kind === "voice") {
        body = voiceEl(m);
      } else {
        body = h(
          "div",
          { class: `sp-bubble${m.kind === "image" ? " sp-imgmsg" : ""}`, tabindex: 0 },
          m.replyTo ? h("div", { class: "sp-quote" }, `${displayName(s, m.replyTo.actor)}：${m.replyTo.text}`) : null,
          m.kind === "image" ? h("span", { class: "sp-imgmsg-label" }, icon("photo", 13), "图片") : null,
          m.text
        );
      }
      onLongPress(body, () => msgMenu(m, body));
      const selectable = !!selecting && isPlainMessage(m) && m.status === "committed";
      const check = selectable ? h("input", { type: "checkbox", class: "sp-msg-check", checked: selecting.has(m.eventId), "aria-label": "选择这条消息" }) : null;
      check?.addEventListener("change", () => {
        if (check.checked) selecting.add(m.eventId);
        else selecting.delete(m.eventId);
        renderSelectBar();
      });
      const node = h(
        "div",
        { class: `sp-msg ${m.mine ? "sp-mine" : "sp-other"}${pending ? " sp-pending" : ""}${isGroup ? " sp-ingroup" : ""}${flat ? " sp-flat" : ""}${runCls}`, dataset: { id: m.eventId } },
        check,
        avatars && !m.mine ? h("div", { class: "sp-msg-av" }, firstOfRun ? avatarBtn(s, m.actor) : null) : null,
        h("div", { class: "sp-msg-col" }, firstOfRun && isGroup && !m.mine ? h("div", { class: "sp-msg-name" }, displayName(s, m.actor)) : null, body, extra),
        avatars && m.mine ? h("div", { class: "sp-msg-av" }, firstOfRun ? avatarBtn(s, "user") : null) : null
      );
      if (pending && m.kind !== "transfer") {
        node.querySelector(".sp-msg-col")?.append(
          h(
            "div",
            { class: "sp-pending-bar" },
            h("span", null, m.reason ?? "需要确认"),
            h("button", { onclick: () => void app.confirmPending(m.eventId).then((r) => !r.ok && phone.toast(r.reason)) }, "确认发送"),
            h("button", { onclick: () => void app.discardPending(m.eventId) }, "不发")
          )
        );
      }
      return node;
    };
    const msgMenu = (m, target) => {
      const plain2 = isPlainMessage(m) && m.status === "committed";
      const items = [];
      if (plain2 && (m.kind === "text" || m.kind === "voice" || m.kind === "location"))
        items.push({
          label: "复制",
          glyph: "copy",
          run: () => {
            void navigator.clipboard?.writeText(m.text).then(
              () => phone.toast("已复制"),
              () => phone.toast("复制失败")
            );
          }
        });
      if (plain2) items.push({ label: "转发", glyph: "forward", run: () => forwardOne(m) });
      if (plain2) items.push({ label: "引用", glyph: "quote", run: () => setReply(m) });
      if (plain2 && m.kind !== "sticker")
        items.push({
          label: "收藏",
          glyph: "star",
          run: () => {
            const s = app.state;
            const who3 = m.mine ? "我" : displayName(s, m.actor);
            const f = m.share ? { kind: "link", title: m.share.title, desc: m.share.desc, from: who3, ref: m.eventId } : { kind: m.kind === "image" ? "photo" : "msg", title: `${who3}${m.kind === "image" ? "发的图片" : m.kind === "voice" ? "的语音" : m.kind === "location" ? "的位置" : "的消息"}`, desc: m.text, from: who3, ref: m.eventId };
            void app.addFav(f).then((r) => phone.toast(r.ok ? "已收藏" : r.reason));
          }
        });
      if (plain2)
        items.push({
          label: "多选",
          glyph: "check",
          run: () => {
            selecting = /* @__PURE__ */ new Set([m.eventId]);
            el2.classList.add("sp-selecting");
            togglePanel(null);
            rendered.clear();
            renderSelectBar();
            update();
          }
        });
      if (plain2 && m.mine)
        items.push({
          label: "撤回",
          glyph: "undo",
          run: () => void app.recall(m.eventId).then((r) => !r.ok && phone.toast(r.reason))
        });
      if (!m.mine) items.push({ label: "拍一拍", glyph: "hand", run: () => void doPat(m.actor) });
      if (!m.mine && m.status === "committed")
        items.push({
          label: "不像 TA",
          glyph: "edit",
          run: async () => {
            const v = await sheet(phone, "这条不像 TA", [{ label: "哪里不像？写一句，以后生成都会注意（例如：TA 不会撒娇 / TA 不知道这件事）", multiline: true }], "记下", { label: "同时删掉这条消息", key: "del" });
            if (!v) return;
            const r = await app.addDont(m.actor, v[0] ?? "");
            if (!r.ok) return phone.toast(r.reason);
            if (v[1] === "del") await app.deleteMessage(m.eventId);
            phone.toast("已记下，可以在 TA 的资料卡里查看和删除");
          }
        });
      items.push({ label: "删除", glyph: "trash", run: () => void app.deleteMessage(m.eventId).then((r) => !r.ok && phone.toast(r.reason)) });
      items.push({
        label: "作废",
        glyph: "close",
        danger: true,
        run: async () => {
          if (!confirm("把这条互动当作没发生过？\n（和“撤回”不同：撤回是剧情里的动作，对方可能看到过；作废会从记录里抹掉，人物也不会知道。）")) return;
          const r = await app.revoke(m.eventId);
          if (r.needsRollback) {
            if (confirm("这条互动已经被之后的正文计入（可能已影响好感等变量）。\n精确撤销需要回退剧情到它之前。\n\n仍然只作废手机里的这条记录吗？")) await app.revoke(m.eventId, true);
          } else if (!r.ok && r.reason) phone.toast(r.reason);
        }
      });
      popMenu(phone, pane, target, items);
    };
    const setReply = (m) => {
      replyTo = m?.eventId;
      replyBar.classList.toggle("sp-hidden", !m);
      if (m) {
        const s = app.state;
        const t = m.kind === "text" ? m.text : m.kind === "image" ? "[图片]" : m.kind === "voice" ? "[语音]" : m.kind === "sticker" ? "[表情]" : `[位置] ${m.text}`;
        replyBar.replaceChildren(h("span", null, `${displayName(s, m.actor)}：${t}`), h("button", { "aria-label": "取消引用", onclick: () => setReply(null) }, icon("close", 14)));
        input.focus();
      }
    };
    const closeMenu = () => menu.classList.add("sp-hidden");
    const replyModeItem = () => {
      const cur2 = app.replyModeOf(scope);
      const label = { auto: "停顿后自动回复", manual: "手动（点按钮才回）", story: "跟正文一起回复" }[cur2];
      return h(
        "button",
        {
          role: "menuitem",
          onclick: async () => {
            closeMenu();
            const v = await pickPerson(phone, "这个会话的回复方式", [
              { id: "auto", name: "停顿后自动回复" },
              { id: "manual", name: "手动：点“让对方回复”才回（省额度）" },
              { id: "story", name: "跟正文一起：等下一段正文后再回" },
              { id: "default", name: "跟随消息设置里的默认方式" }
            ]);
            if (!v) return;
            app.setConvReplyMode(scope, v === "default" ? null : v);
            phone.toast("已设置");
          }
        },
        `回复方式：${label}`
      );
    };
    const bgItems = () => [
      replyModeItem(),
      h("button", { role: "menuitem", onclick: () => (closeMenu(), pane.push(chatSettingsView)) }, "聊天背景与气泡（所有会话）"),
      h(
        "button",
        {
          role: "menuitem",
          onclick: async () => {
            closeMenu();
            const id = await chooseImage(phone, "chatbg", "本会话背景图", phone.settings.convBgs[bgKey]);
            if (id === null) return;
            if (id) phone.settings.convBgs[bgKey] = id;
            else delete phone.settings.convBgs[bgKey];
            saveSettings();
            void applyConvBg();
          }
        },
        "设置本会话背景图"
      ),
      phone.settings.convBgs[bgKey] ? h(
        "button",
        {
          role: "menuitem",
          onclick: () => {
            closeMenu();
            delete phone.settings.convBgs[bgKey];
            saveSettings();
            void applyConvBg();
          }
        },
        "恢复默认背景"
      ) : null
    ];
    const deleteConv = h(
      "button",
      {
        role: "menuitem",
        onclick: () => {
          closeMenu();
          if (confirm("删除这个会话？只从你的手机移除，不改变已发生的剧情。")) void app.deleteConversation(convId).then(() => back());
        }
      },
      "删除会话"
    );
    const toggleMenu = () => {
      const s = app.state;
      if (!s) return;
      if (isGroup) {
        const g = groupStates(s, app.chat()).get(ref.id);
        menu.replaceChildren(
          ...nn(
            h("button", { role: "menuitem", onclick: () => (closeMenu(), pane.push(groupInfoView(ref.id))) }, `群聊信息 · 成员（${(g?.members.length ?? 0) + (g?.userIn ? 1 : 0)}）`),
            ...bgItems(),
            g?.userIn ? h(
              "button",
              {
                role: "menuitem",
                class: "sp-danger",
                onclick: () => {
                  closeMenu();
                  if (confirm("退出群聊？此前的聊天记录会保留，之后收不到这个群的新消息。")) void app.leaveGroup(ref.id).then((r) => phone.toast(r.ok ? "已退出群聊" : r.reason));
                }
              },
              "退出群聊"
            ) : null,
            deleteConv,
            h("button", { role: "menuitem", onclick: () => closeMenu() }, "取消")
          )
        );
      } else {
        const blocked = !!s.contacts[ref.id]?.blocked;
        menu.replaceChildren(
          ...nn(
            h("button", { role: "menuitem", onclick: () => (closeMenu(), openInfo()) }, "联系人资料"),
            ...bgItems(),
            h(
              "button",
              { role: "menuitem", onclick: () => (closeMenu(), void app.setBlocked(ref.id, !blocked).then((r) => phone.toast(r.ok ? blocked ? "已解除拉黑" : "已拉黑（只在本 App 生效）" : r.reason))) },
              blocked ? "解除拉黑" : "拉黑（只在本 App）"
            ),
            deleteConv,
            h("button", { role: "menuitem", onclick: () => closeMenu() }, "取消")
          )
        );
      }
      menu.classList.toggle("sp-hidden");
    };
    const scope = isGroup ? { groupId: ref.id } : { personId: ref.id };
    const doRefresh = () => {
      const wait = app.refreshWait(scope);
      if (wait > 0) return phone.toast(`刷新冷却中，${Math.ceil(wait / 1e3)} 秒后再试`);
      void app.refresh(scope);
    };
    const sendRich = async (text, kind, sticker) => {
      const opId = newId("op");
      const opts = { ...replyTo ? { replyTo } : {}, ...sticker ? { sticker } : {} };
      const r = isGroup ? await app.groupSend(ref.id, text, opId, kind, opts) : await app.send(ref.id, text, opId, kind, opts);
      if (r.ok) {
        setReply(null);
        scrollBottom(true);
      } else phone.toast(r.reason);
      return r;
    };
    const send = async () => {
      const text = input.value;
      if (!text.trim()) return;
      sendBtn.toggleAttribute("disabled", true);
      const r = await sendRich(text, voiceMode ? "voice" : "text");
      sendBtn.toggleAttribute("disabled", false);
      if (r.ok) {
        if (input.value === text) input.value = "";
        saveDraft(convId, input.value);
        autosize();
      }
    };
    const sendImage = async () => {
      const v = await sheet(phone, "发送图片", [{ label: "用一句话描述这张图片", placeholder: "例如：窗外的晚霞，橘粉色的云", multiline: true }], "发送");
      const desc = v?.[0]?.trim();
      if (desc) await sendRich(desc, "image");
    };
    const sendLocation = async () => {
      const v = await sheet(phone, "发送位置", [{ label: "地点", placeholder: "例如：学校东门的便利店" }], "发送");
      const place = v?.[0]?.trim();
      if (place) await sendRich(place, "location");
    };
    const doPat = async (target) => {
      const r = await app.pat(where, target);
      if (!r.ok) phone.toast(r.reason);
    };
    const patSomeone = async () => {
      const s = app.state;
      if (!s) return;
      if (!isGroup) return doPat(ref.id);
      const g = groupStates(s, app.chat()).get(ref.id);
      if (!g) return;
      const v = await pickPerson(phone, "拍一拍谁？", g.members.map((id) => ({ id, name: displayName(s, id) })));
      if (v) await doPat(v);
    };
    const openPacket = (packetId) => {
      const s = app.state;
      const p = s ? redPacketStates(s, app.chat()).get(packetId) : void 0;
      if (!s || !p) return;
      const blocked = grabBlocker(s, app.chat(), p, "user");
      if (p.from === "user" && p.to) return pane.push(redPacketDetailView(packetId));
      if (blocked) return pane.push(redPacketDetailView(packetId));
      openEnvelope(phone, pane, s, p.from, p.note, async () => {
        const r = await app.grabRedPacket(packetId);
        if (!r.ok) phone.toast(r.reason);
        pane.push(redPacketDetailView(packetId));
      });
    };
    const shareLink = async () => {
      const v = await sheet(
        phone,
        "分享链接 / 文章",
        [
          { label: "标题", placeholder: "例如：一首歌、一篇文章、一个视频的名字" },
          { label: "内容摘要（对方“看到”的就是这些）", placeholder: "写下文章要点、歌词大意、视频讲了什么……", multiline: true },
          { label: "附言（可选）", placeholder: "你看这个！" }
        ],
        "发送"
      );
      if (!v || !(v[0]?.trim() || v[1]?.trim())) return;
      const r = await app.sendShare(where, { source: "link", title: v[0]?.trim() || v[1].trim().slice(0, 20), desc: v[1]?.trim() ?? "" }, v[2] ?? "");
      if (!r.ok) phone.toast(r.reason);
      else scrollBottom(true);
    };
    const chatTitle = () => {
      const s = app.state;
      return isGroup ? `${groupStates(s, app.chat()).get(ref.id)?.name ?? "群聊"}的聊天记录` : `我和${displayName(s, ref.id)}的聊天记录`;
    };
    const itemOf = (m) => {
      const s = app.state;
      const t = m.kind === "text" ? m.text : m.kind === "image" ? `[图片：${m.text}]` : m.kind === "voice" ? `[语音：${m.text}]` : m.kind === "location" ? `[位置：${m.text}]` : m.kind === "sticker" ? `[表情：${m.text}]` : `[分享：${m.share?.title ?? m.text}]`;
      return { name: m.mine ? s.me?.nickname || names().user : displayName(s, m.actor), text: t };
    };
    const forwardOne = (m) => {
      pane.push(
        shareTargetView("转发给", async (target, note2) => {
          const opId = newId("op");
          const opts = { ...m.sticker ? { sticker: m.sticker } : {}, ...m.share ? { share: m.share } : {} };
          const kind = m.kind;
          const r = target.group ? await app.groupSend(target.group, m.text, opId, kind, opts) : await app.send(target.dm, m.text, opId, kind, opts);
          if (r.ok && note2.trim()) await (target.group ? app.groupSend(target.group, note2, newId("op")) : app.send(target.dm, note2, newId("op")));
          return r;
        })
      );
    };
    const forwardSelected = () => {
      const s = app.state;
      if (!s || !selecting?.size) return;
      const msgs = convMessages(s, app.chat(), convId).filter((m) => selecting.has(m.eventId));
      const share = { source: "chat", title: chatTitle(), desc: "", items: msgs.map(itemOf) };
      exitSelect();
      openShare(phone, share);
    };
    const togglePanel = (which) => {
      const want = which && (which === "tools" ? tools : stickerPanel).classList.contains("sp-hidden") ? which : null;
      tools.classList.toggle("sp-hidden", want !== "tools");
      stickerPanel.classList.toggle("sp-hidden", want !== "stickers");
      plusBtn.setAttribute("aria-expanded", String(want === "tools"));
      smileBtn.setAttribute("aria-expanded", String(want === "stickers"));
      if (want === "stickers") void renderStickers();
    };
    const renderStickers = async () => {
      const mine = await myStickers(phone);
      const tile = (content, label, run, onEdit) => {
        const b = h("button", { class: "sp-st-tile", title: onEdit ? `${label}（右键改含义）` : label, "aria-label": `表情：${label}`, onclick: run }, content, h("span", { class: "sp-st-label" }, label));
        if (onEdit)
          b.addEventListener("contextmenu", (e) => {
            e.preventDefault();
            onEdit();
          });
        return b;
      };
      const userTiles = mine.map((st) => {
        const img = h("span", { class: "sp-st-img" });
        void imageUrl(st.id).then((u) => u && (img.style.backgroundImage = `url("${u}")`));
        const edit = () => void editMeaning(phone, st.id, st.meaning).then((m) => m && void renderStickers());
        return tile(img, st.meaning || "未写含义", () => {
          if (!st.meaning) return edit();
          togglePanel(null);
          void sendRich(st.meaning, "sticker", st.id);
        }, edit);
      });
      const add = h(
        "button",
        {
          class: "sp-st-tile sp-st-add",
          title: "上传表情（可以一次选多张）",
          onclick: async () => {
            const n = await addStickers(phone);
            if (n) void renderStickers();
          }
        },
        h("span", { class: "sp-st-img sp-st-plus" }, icon("plus", 22)),
        h("span", { class: "sp-st-label" }, "添加")
      );
      stickerPanel.replaceChildren(
        h("div", { class: "sp-st-grid" }, add, ...userTiles, ...BUILTIN_STICKERS.map((st) => tile(h("span", { class: "sp-st-glyph" }, st.glyph), st.meaning, () => (togglePanel(null), void sendRich(st.meaning, "sticker", st.id))))),
        h("div", { class: "sp-st-hint" }, "上传的表情一直保存在这台设备；模型只看得到你写的含义。右键自己的表情可以改含义，删除在 设置 → 素材库。")
      );
    };
    plusBtn.addEventListener("click", () => togglePanel("tools"));
    smileBtn.addEventListener("click", () => togglePanel("stickers"));
    voiceBtn.addEventListener("click", () => {
      voiceMode = !voiceMode;
      el2.classList.toggle("sp-voice-mode", voiceMode);
      voiceBtn.replaceChildren(icon(voiceMode ? "keyboard" : "mic", 20));
      input.placeholder = voiceMode ? "说点什么（发送后显示为语音）" : "";
      input.focus();
    });
    sendBtn.addEventListener("click", () => void send());
    input.addEventListener("focus", () => togglePanel(null));
    input.addEventListener("compositionstart", () => composing = true);
    input.addEventListener("compositionend", () => composing = false);
    input.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || composing || e.isComposing || e.keyCode === 229) return;
      const sendKey = phone.settings.enterToSend ? !e.shiftKey && !e.ctrlKey : e.ctrlKey || e.metaKey;
      if (sendKey) {
        e.preventDefault();
        void send();
      }
    });
    const autosize = () => {
      input.style.height = "auto";
      input.style.height = `${Math.min(input.scrollHeight, 120)}px`;
      el2.classList.toggle("sp-has-text", !!input.value.trim());
    };
    input.addEventListener("input", () => {
      saveDraft(convId, input.value);
      autosize();
    });
    const update = () => {
      const s = app.state;
      if (!s) return;
      let blockedText = "";
      if (isGroup) {
        const g = groupStates(s, app.chat()).get(ref.id);
        title.textContent = g ? `${g.name}（${g.members.length + 1}）` : "群聊";
        if (g && !g.userIn) blockedText = "你已退出这个群，之后收不到新消息；此前的记录仍然保留。";
      } else {
        title.textContent = displayName(s, ref.id);
        if (s.contacts[ref.id]?.blocked) blockedText = "你已在本 App 拉黑对方，解除后才能发消息。";
      }
      note.textContent = blockedText;
      note.classList.toggle("sp-hidden", !blockedText);
      input.disabled = !!blockedText;
      for (const b of [sendBtn, plusBtn, smileBtn, voiceBtn]) b.toggleAttribute("disabled", !!blockedText);
      typing.classList.toggle("sp-hidden", !app.typing.has(ref.id));
      const waiting = app.awaiting.has(ref.id);
      askBar.classList.toggle("sp-hidden", !waiting);
      if (waiting) {
        const story = app.replyModeOf(scope) === "story";
        askBar.replaceChildren(
          h("span", null, story ? "会在下一段正文之后回复" : "想说的都说完了？"),
          h("button", { class: "sp-mini-btn sp-solid", onclick: () => app.replyNow(scope) }, icon("sparkle", 14), story ? "现在就回" : "让对方回复")
        );
      }
      const msgs = convMessages(s, app.chat(), convId);
      const readNow = isGroup ? "" : JSON.stringify(dmReadState(s, app.chat(), ref.id));
      const sig = (m) => `${readNow}|${m.status}|${m.kind}|${m.text}|${m.transfer?.status ?? ""}|${m.packet?.grabs.length ?? ""}|${openVoice.has(m.eventId)}|${selecting ? selecting.has(m.eventId) : "-"}`;
      const next = new Map(msgs.map((m) => [m.eventId, sig(m)]));
      const same2 = next.size === rendered.size && [...next].every(([k, v]) => rendered.get(k) === v);
      if (!same2) {
        const hadNew = msgs.some((m) => !rendered.has(m.eventId) && !m.mine);
        const wasBottom = atBottom;
        const keep = list.scrollTop;
        const tl = timeline(s, app.chat());
        const readSt = isGroup ? null : dmReadState(s, app.chat(), ref.id);
        const nodes = [];
        let lastT = null;
        msgs.forEach((m, i) => {
          const t = tl.at.get(m.eventId);
          if (t !== void 0 && (lastT === null || t - lastT >= 5)) nodes.push(h("div", { class: "sp-timesep" }, chatTimeLabel(t, tl.now.minutes)));
          if (t !== void 0) lastT = t;
          const node = bubble(m, msgs[i - 1], msgs[i + 1]);
          if (readSt?.lastMine === m.eventId && m.status === "committed") node.querySelector(".sp-msg-col")?.append(h("div", { class: `sp-read${readSt.read ? " sp-on" : ""}` }, readSt.read ? "已读" : "送达"));
          nodes.push(node);
        });
        list.replaceChildren(...msgs.length ? nodes : [h("div", { class: "sp-empty sp-chat-empty" }, "还没有消息，打个招呼吧")]);
        rendered = next;
        if (wasBottom) scrollBottom();
        else {
          list.scrollTop = keep;
          if (hadNew) newPill.classList.remove("sp-hidden");
        }
      }
      if (phone.paneVisible(pane) && atBottom) void app.markRead(convId);
    };
    update();
    requestAnimationFrame(() => {
      autosize();
      scrollBottom();
    });
    return { el: el2, update, detail: true, personId: ref.id };
  };
}
function shareCard(sh, onOpen) {
  const src = SHARE_SOURCES[sh.source] ?? sh.source;
  const glyph = sh.source === "moment" ? "moments" : sh.source === "chat" ? "chat" : sh.source === "square" ? "square" : sh.source === "calendar" ? "calendar" : sh.source === "shop" ? "bag" : sh.source === "book" ? "book" : sh.source === "note" ? "note" : sh.source === "photo" ? "photo" : sh.source === "fav" ? "star" : sh.source === "music" ? "music" : sh.source === "mail" ? "mail" : "link";
  const lines = sh.items?.length ? sh.items.slice(0, 3).map((i) => `${i.name}：${i.text}`) : [sh.desc];
  return h(
    "button",
    { class: "sp-share", onclick: onOpen, "aria-label": `分享：${sh.title}` },
    h("div", { class: "sp-share-title" }, sh.title),
    h("div", { class: "sp-share-body" }, h("div", { class: "sp-share-desc" }, lines.filter(Boolean).join("\n")), sh.items?.length ? null : h("span", { class: "sp-share-ic" }, icon(glyph, 20))),
    h("div", { class: "sp-share-foot" }, sh.author ? `${src} · ${sh.author}` : src)
  );
}
function shareDetailView(sh) {
  return (phone) => {
    const src = SHARE_SOURCES[sh.source] ?? sh.source;
    const el2 = h(
      "div",
      { class: "sp-app-screen" },
      nav(phone, src),
      h(
        "div",
        { class: "sp-app-body sp-form sp-share-detail" },
        h("h2", { class: "sp-share-h" }, sh.title),
        sh.author ? h("div", { class: "sp-hint" }, `来自 ${sh.author}`) : null,
        sh.items?.length ? h("ul", { class: "sp-list sp-rounded" }, sh.items.map((i) => h("li", null, h("div", { class: "sp-row sp-row-compact sp-row-top-align" }, avatar(i.name, 32), h("div", { class: "sp-row-main" }, h("div", { class: "sp-row-sub" }, i.name), h("div", { class: "sp-wrap" }, i.text)))))) : h("p", { class: "sp-share-text" }, sh.desc || "（没有更多内容）"),
        h("button", { class: "sp-btn-primary", onclick: () => openShare(phone, sh) }, "转发给朋友")
      )
    );
    return { el: el2 };
  };
}
function shareTargetView(title, send) {
  return (phone) => {
    const pane = phone.creating;
    const back = phone.backFn(pane);
    const app = phone.app;
    const s = app.state;
    const body = h("div", { class: "sp-app-body" });
    const pick = async (where, name) => {
      const v = await sheet(phone, `发送给 ${name}`, [{ label: "附言（可选）", placeholder: "说点什么" }], "发送");
      if (!v) return;
      const r = await send(where, v[0] ?? "");
      if (!r.ok) return phone.toast(r.reason ?? "发送失败");
      phone.toast("已发送");
      back();
    };
    if (!s) body.append(h("div", { class: "sp-empty" }, "先在酒馆里打开一个聊天"));
    else {
      const convs = convList(s, app.chat()).filter((c) => c.group ? c.group.userIn : c.person && s.contacts[c.person.id] && !s.contacts[c.person.id].blocked);
      const inConv = new Set(convs.filter((c) => !c.group).map((c) => c.key));
      const others = Object.values(s.people).filter((p) => s.contacts[p.id] && !s.contacts[p.id].blocked && !inConv.has(p.id));
      const row = (av, name, onclick) => h("li", null, h("button", { class: "sp-row sp-row-compact", onclick }, av, h("div", { class: "sp-row-main" }, h("span", { class: "sp-row-name" }, name))));
      body.append(
        ...nn(
          convs.length ? h("div", { class: "sp-section-title sp-pad" }, "最近聊天") : null,
          convs.length ? h("ul", { class: "sp-list" }, convs.map((c) => row(c.group ? groupAvatar(c.group.members.map((m) => s.people[m]?.name ?? "?"), 40) : pav(s, c.key, 40), c.title, () => void pick(c.group ? { group: c.key } : { dm: c.key }, c.title)))) : null,
          others.length ? h("div", { class: "sp-section-title sp-pad" }, "联系人") : null,
          others.length ? h("ul", { class: "sp-list" }, others.map((p) => row(pav(s, p.id, 40), displayName(s, p.id), () => void pick({ dm: p.id }, displayName(s, p.id))))) : null,
          !convs.length && !others.length ? h("div", { class: "sp-empty" }, "还没有可以分享的联系人") : null
        )
      );
    }
    const el2 = h("div", { class: "sp-app-screen" }, nav(phone, title), body);
    return { el: el2 };
  };
}
function openShare(phone, share) {
  phone.activePane.push(shareTargetView("分享给", (where, note) => phone.app.sendShare(where, share, note)));
}
function pickPerson(phone, title, people) {
  return new Promise((resolve) => {
    const pane = phone.activePane;
    const close = (v) => {
      mask.remove();
      resolve(v);
    };
    const mask = h(
      "div",
      { class: "sp-sheet-mask", onclick: (e) => e.target === mask && close(null) },
      h(
        "div",
        { class: "sp-sheet sp-action-sheet", role: "dialog", "aria-label": title },
        h("div", { class: "sp-sheet-title" }, title),
        h("div", { class: "sp-action-list" }, people.map((p) => h("button", { class: "sp-action-item", onclick: () => close(p.id) }, p.name))),
        h("button", { class: "sp-action-item sp-action-cancel", onclick: () => close(null) }, "取消")
      )
    );
    pane.el.append(mask);
  });
}
function openEnvelope(phone, pane, s, from, note, onOpen) {
  const openBtn = h("button", { class: "sp-env-open", "aria-label": "开" }, "開");
  const mask = h(
    "div",
    { class: "sp-sheet-mask sp-env-mask", onclick: (e) => e.target === mask && mask.remove() },
    h(
      "div",
      { class: "sp-env", role: "dialog", "aria-label": "红包" },
      h("button", { class: "sp-env-close", "aria-label": "关闭", onclick: () => mask.remove() }, icon("close", 18)),
      h("div", { class: "sp-env-from" }, pav(s, from, 30), h("span", null, `${displayName(s, from)}发出的红包`)),
      h("div", { class: "sp-env-note" }, note || "恭喜发财，大吉大利"),
      openBtn
    )
  );
  openBtn.addEventListener("click", async () => {
    openBtn.disabled = true;
    openBtn.classList.add("sp-spin");
    await onOpen();
    mask.remove();
  });
  pane.el.append(mask);
}
function redPacketComposeView(where) {
  return (phone) => {
    const pane = phone.creating;
    const back = phone.backFn(pane);
    const app = phone.app;
    const s = app.state;
    const w = s ? walletState(s, app.chat()) : null;
    const isGroup = !!where.group;
    const g = s && where.group ? groupStates(s, app.chat()).get(where.group) : void 0;
    let mode = "lucky";
    const amount = h("input", { class: "sp-rp-input", inputmode: "decimal", placeholder: "0.00", "aria-label": "金额" });
    const count = h("input", { class: "sp-rp-input", inputmode: "numeric", placeholder: "填写个数", value: g ? String(Math.max(1, g.members.length)) : "1", "aria-label": "红包个数" });
    const noteInput = h("input", { class: "sp-rp-note", placeholder: "恭喜发财，大吉大利", maxlength: 30 });
    const total = h("div", { class: "sp-rp-total" });
    const modeLabel = h("span", { class: "sp-rp-label" });
    const modeBtn = h("button", { class: "sp-link sp-rp-mode" });
    const opId = newId("op");
    const cur2 = w?.currency ?? "¥";
    const calc = () => {
      const a = Number(amount.value) || 0;
      const n = isGroup ? Math.max(1, Math.floor(Number(count.value) || 1)) : 1;
      const sum = isGroup && mode === "normal" ? a * n : a;
      total.textContent = `${cur2}${sum.toFixed(2)}`;
      modeLabel.textContent = isGroup ? mode === "lucky" ? "总金额" : "单个金额" : "金额";
      modeBtn.textContent = mode === "lucky" ? "当前为拼手气红包，改为普通红包" : "当前为普通红包，改为拼手气红包";
      return { sum, n };
    };
    modeBtn.addEventListener("click", () => {
      mode = mode === "lucky" ? "normal" : "lucky";
      calc();
    });
    amount.addEventListener("input", calc);
    count.addEventListener("input", calc);
    calc();
    const submit = h("button", { class: "sp-btn-primary sp-btn-packet" }, "塞钱进红包");
    submit.addEventListener("click", async () => {
      const { sum, n } = calc();
      if (!(sum > 0)) return phone.toast("请填写金额");
      if (!confirm(`从零钱支付 ${cur2}${sum.toFixed(2)}？`)) return;
      submit.disabled = true;
      const r = await app.sendRedPacket(where, sum.toFixed(2), n, mode, noteInput.value, opId);
      submit.disabled = false;
      if (!r.ok) return phone.toast(r.reason);
      back();
    });
    const el2 = h(
      "div",
      { class: "sp-app-screen sp-rp-screen" },
      nav(phone, "发红包"),
      h(
        "div",
        { class: "sp-app-body sp-form" },
        !w?.initialized ? h("p", { class: "sp-hint" }, "还没有设置零钱余额，先去“我 → 钱包”设置。") : null,
        isGroup ? h("label", { class: "sp-rp-row" }, h("span", { class: "sp-rp-label" }, "红包个数"), count, h("span", { class: "sp-rp-unit" }, "个")) : null,
        h("label", { class: "sp-rp-row" }, modeLabel, h("span", { class: "sp-rp-unit" }, cur2), amount),
        isGroup ? modeBtn : null,
        h("label", { class: "sp-rp-row" }, noteInput),
        total,
        submit,
        w?.initialized ? h("p", { class: "sp-hint sp-center" }, `零钱可用 ${formatMoney(w.available, cur2)}`) : null,
        h("p", { class: "sp-hint sp-center" }, "未被领取的部分在零钱里显示为“冻结”。")
      )
    );
    requestAnimationFrame(() => amount.focus());
    return { el: el2 };
  };
}
function redPacketDetailView(packetId) {
  return (phone) => {
    const app = phone.app;
    const body = h("div", { class: "sp-app-body sp-rp-detail" });
    const el2 = h("div", { class: "sp-app-screen sp-rp-screen-detail" }, nav(phone, ""), body);
    const render = () => {
      const s = app.state;
      const p = s ? redPacketStates(s, app.chat()).get(packetId) : void 0;
      if (!s || !p) return body.replaceChildren(h("div", { class: "sp-empty" }, "这个红包已不存在（可能剧情已回退）"));
      const cur2 = walletState(s, app.chat()).currency;
      const mine = p.grabs.find((g) => g.actor === "user");
      const finished = p.grabs.length >= p.shares.length;
      const best = finished && p.mode === "lucky" && p.count > 1 ? p.grabs.reduce((x, y) => y.amount > x.amount ? y : x, p.grabs[0]) : void 0;
      const got = p.grabs.reduce((n, g) => n + g.amount, 0);
      body.replaceChildren(
        ...nn(
          h("div", { class: "sp-rp-head" }),
          h("div", { class: "sp-rp-from" }, pav(s, p.from, 44), h("div", { class: "sp-rp-from-name" }, `${displayName(s, p.from)}发出的红包`), p.mode === "lucky" && p.count > 1 ? h("span", { class: "sp-rp-tag" }, "拼") : null),
          h("div", { class: "sp-rp-note2" }, p.note),
          mine ? h("div", { class: "sp-rp-big" }, formatMoney(mine.amount, cur2)) : null,
          mine ? h("div", { class: "sp-rp-sub" }, "已存入零钱") : !finished && p.from !== "user" ? null : null,
          h("div", { class: "sp-rp-summary" }, `${p.count} 个红包共 ${formatMoney(p.total, cur2)}，${finished ? "已全部领完" : `已领取 ${p.grabs.length}/${p.count} 个，共 ${formatMoney(got, cur2)}`}`),
          p.grabs.length ? h(
            "ul",
            { class: "sp-list sp-rounded" },
            p.grabs.map(
              (g) => h(
                "li",
                null,
                h("div", { class: "sp-row sp-row-compact" }, pav(s, g.actor, 36), h("div", { class: "sp-row-main" }, h("div", { class: "sp-row-name" }, displayName(s, g.actor))), h("div", { class: "sp-rp-amt" }, formatMoney(g.amount, cur2), best?.eventId === g.eventId ? h("em", null, "手气最佳") : null))
              )
            )
          ) : h("div", { class: "sp-empty" }, "还没有人领取")
        )
      );
    };
    render();
    return { el: el2, update: render };
  };
}

// src/ui/social-views.ts
var nn = (...xs) => xs.filter((x) => !!x);
function nav(phone, title, ...right) {
  return h(
    "header",
    { class: "sp-nav" },
    phone.backButton(phone.creating),
    typeof title === "string" ? h("div", { class: "sp-nav-title" }, title) : title,
    h("div", { class: "sp-nav-right" }, right)
  );
}
function groupAvatar(names2, size = 46) {
  return h(
    "div",
    { class: "sp-gavatar", style: { width: `${size}px`, height: `${size}px`, gridTemplateRows: "1fr 1fr" } },
    names2.slice(0, 4).map(
      (n, i, all) => h(
        "span",
        {
          style: {
            background: avatarColor(n),
            // 两人：对角摆放；三人：上面一个居中
            ...all.length === 1 ? { gridArea: "1 / 1 / 3 / 3", fontSize: "18px" } : all.length === 2 ? { gridArea: i === 0 ? "1 / 1" : "2 / 2" } : all.length === 3 && i === 0 ? { gridColumn: "1 / 3", width: "50%", justifySelf: "center" } : {}
          }
        },
        Array.from(n)[0] ?? ""
      )
    )
  );
}
function sheet(phone, title, fields, okText, check) {
  return new Promise((resolve) => {
    const pane = phone.activePane;
    const inputs = fields.map(
      (f) => f.multiline ? h("textarea", { class: "sp-field", rows: 3, placeholder: f.placeholder ?? "", value: f.value ?? "" }) : h("input", { class: "sp-field", placeholder: f.placeholder ?? "", value: f.value ?? "" })
    );
    const checkbox = h("input", { type: "checkbox", class: "sp-check" });
    const close = (v) => {
      el2.remove();
      resolve(v);
    };
    const el2 = h(
      "div",
      { class: "sp-sheet-mask", onclick: (e) => e.target === el2 && close(null) },
      h(
        "div",
        { class: "sp-sheet", role: "dialog", "aria-label": title },
        h("div", { class: "sp-sheet-title" }, title),
        fields.map((f, i) => h("label", { class: "sp-label" }, f.label, inputs[i])),
        check ? h("label", { class: "sp-check-row" }, checkbox, check.label) : null,
        h(
          "div",
          { class: "sp-sheet-btns" },
          h("button", { class: "sp-btn-plain", onclick: () => close(null) }, "取消"),
          h("button", { class: "sp-btn-primary", onclick: () => close([...inputs.map((x) => x.value), ...check ? [checkbox.checked ? check.key : ""] : []]) }, okText)
        )
      )
    );
    pane.el.append(el2);
    inputs[0]?.focus();
  });
}
function pav(s, id, size = 40) {
  if (id === "user") return avatar(s.me?.nickname || names().user, size, s.me?.avatar);
  const p = s.people[id];
  return avatar(p?.name ?? "?", size, p?.avatar);
}
function createGroupView(phone) {
  const pane = phone.creating;
  const back = phone.backFn(pane);
  const app = phone.app;
  const s = app.state;
  const name = h("input", { class: "sp-field", placeholder: "群名称（可选）", maxlength: 40 });
  const picks = /* @__PURE__ */ new Set();
  const people = s ? Object.values(s.people).filter((p) => s.contacts[p.id] && !s.contacts[p.id].blocked) : [];
  const el2 = h(
    "div",
    { class: "sp-app-screen" },
    nav(phone, "发起群聊"),
    h(
      "div",
      { class: "sp-app-body sp-form" },
      h("div", { class: "sp-section-title" }, "群名称"),
      name,
      h("div", { class: "sp-section-title" }, "选择联系人（至少两位）"),
      people.length ? h(
        "ul",
        { class: "sp-list sp-rounded" },
        people.map(
          (p) => h(
            "li",
            null,
            h(
              "label",
              { class: "sp-row" },
              h("input", { type: "checkbox", class: "sp-check", onchange: (e) => e.target.checked ? picks.add(p.id) : picks.delete(p.id) }),
              pav(s, p.id, 36),
              h("div", { class: "sp-row-main" }, h("span", { class: "sp-row-name" }, displayName(s, p.id)))
            )
          )
        )
      ) : h("div", { class: "sp-empty" }, "先在通讯录添加联系人"),
      h(
        "button",
        {
          class: "sp-btn-primary",
          onclick: async () => {
            const r = await app.createGroup(name.value, [...picks]);
            if (!r.ok) return phone.toast(r.reason);
            back();
            const gid = [...groupStates(app.state, app.chat()).values()].sort((x, y) => y.createdSeq - x.createdSeq)[0]?.id;
            if (gid) phone.openDetail(phone.creating, groupChatView(gid));
          }
        },
        "创建群聊"
      )
    )
  );
  return { el: el2 };
}
function groupInfoView(groupId) {
  return (phone) => {
    const app = phone.app;
    const body = h("div", { class: "sp-app-body sp-form" });
    const el2 = h("div", { class: "sp-app-screen" }, nav(phone, "群聊信息"), body);
    let mode = "view";
    const picks = /* @__PURE__ */ new Set();
    const render = () => {
      const s = app.state;
      const g = s ? groupStates(s, app.chat()).get(groupId) : void 0;
      if (!s || !g) return body.replaceChildren(h("div", { class: "sp-empty" }, "群聊不存在"));
      const { user } = names();
      const isOwner = g.owner === "user";
      const others = Object.values(s.people).filter((p) => s.contacts[p.id] && !s.contacts[p.id].blocked && !g.members.includes(p.id));
      const member = (id, label, ownerTag) => h("button", { class: "sp-member", onclick: () => id === "user" ? phone.meViewFactory && phone.creating.push(phone.meViewFactory) : phone.personViewFactory && phone.creating.push(phone.personViewFactory(id)) }, pav(s, id, 48), h("span", null, label), ownerTag ? h("em", { class: "sp-owner" }, "群主") : null);
      const pickList = (ids) => h(
        "ul",
        { class: "sp-list sp-rounded" },
        ids.map(
          (id) => h(
            "li",
            null,
            h(
              "label",
              { class: "sp-row sp-row-compact" },
              h("input", { type: "checkbox", class: "sp-check", onchange: (e) => e.target.checked ? picks.add(id) : picks.delete(id) }),
              pav(s, id, 36),
              h("span", { class: "sp-row-name" }, displayName(s, id))
            )
          )
        )
      );
      const parts2 = [
        h(
          "div",
          { class: "sp-members-card" },
          h("div", { class: "sp-members" }, member("user", user, isOwner), ...g.members.map((m) => member(m, displayName(s, m), g.owner === m))),
          g.userIn ? h(
            "div",
            { class: "sp-member-actions" },
            h("button", { class: "sp-mini-btn", disabled: !others.length, onclick: () => (mode = "invite", picks.clear(), render()) }, "＋ 邀请"),
            isOwner ? h("button", { class: "sp-mini-btn sp-danger", disabled: !g.members.length, onclick: () => (mode = "kick", picks.clear(), render()) }, "－ 移出") : null
          ) : null
        )
      ];
      if (mode === "invite" && g.userIn) {
        parts2.push(
          h("div", { class: "sp-section-title" }, "选择要邀请的联系人"),
          pickList(others.map((p) => p.id)),
          h("div", { class: "sp-sheet-btns" }, h("button", { class: "sp-btn-plain", onclick: () => (mode = "view", render()) }, "取消"), h("button", { class: "sp-btn-primary", onclick: async () => {
            const r = await app.inviteToGroup(groupId, [...picks]);
            phone.toast(r.ok ? "已邀请" : r.reason);
            if (r.ok) {
              mode = "view";
              render();
            }
          } }, "邀请"))
        );
      } else if (mode === "kick" && isOwner) {
        parts2.push(
          h("div", { class: "sp-section-title" }, "选择要移出的成员"),
          pickList(g.members),
          h("div", { class: "sp-sheet-btns" }, h("button", { class: "sp-btn-plain", onclick: () => (mode = "view", render()) }, "取消"), h("button", { class: "sp-btn-primary sp-btn-danger", onclick: async () => {
            const r = await app.kickFromGroup(groupId, [...picks]);
            phone.toast(r.ok ? "已移出" : r.reason);
            if (r.ok) {
              mode = "view";
              render();
            }
          } }, "移出"))
        );
      }
      parts2.push(
        h(
          "div",
          { class: "sp-cells sp-grouped sp-mt" },
          h(
            "button",
            {
              class: "sp-cell sp-cell-row",
              disabled: !g.userIn,
              onclick: async () => {
                const v = await sheet(phone, "修改群名", [{ label: "群名", value: g.name }], "保存");
                if (!v) return;
                const r = await app.renameGroup(groupId, v[0] ?? "");
                phone.toast(r.ok ? "群名已修改" : r.reason);
                render();
              }
            },
            h("span", { class: "sp-cell-text" }, "群聊名称"),
            h("span", { class: "sp-cell-val" }, g.name),
            h("span", { class: "sp-chev" }, "›")
          )
        ),
        !isOwner && g.userIn ? h("p", { class: "sp-hint sp-center" }, "只有群主可以移出成员") : null
      );
      body.replaceChildren(...parts2.filter((x) => !!x));
    };
    render();
    return { el: el2, update: () => mode === "view" && render() };
  };
}
function transferView(personId) {
  return (phone) => {
    const pane = phone.creating;
    const back = phone.backFn(pane);
    const app = phone.app;
    const s = app.state;
    const w = s ? walletState(s, app.chat()) : null;
    const name = s ? displayName(s, personId) : "";
    const amount = h("input", { class: "sp-tf-input", inputmode: "decimal", placeholder: "", "aria-label": "转账金额" });
    let remarkText = "";
    const remarkBtn = h("button", { class: "sp-tf-remark" }, "添加转账说明");
    remarkBtn.addEventListener("click", async () => {
      const v = await sheet(phone, "转账说明", [{ label: "说明（对方可见）", value: remarkText }], "确定");
      if (v) {
        remarkText = (v[0] ?? "").slice(0, 40);
        remarkBtn.textContent = remarkText ? `${remarkText}　修改` : "添加转账说明";
      }
    });
    const opId = newId("op");
    const btn = h("button", { class: "sp-btn-primary sp-btn-green" }, "转账");
    amount.addEventListener("input", () => btn.disabled = !amount.value.trim());
    btn.disabled = true;
    const confirmPay = () => {
      const cents = Math.round(Number(amount.value) * 100);
      const cur2 = w?.currency ?? "¥";
      const mask = h(
        "div",
        { class: "sp-sheet-mask", onclick: (e) => e.target === mask && mask.remove() },
        h(
          "div",
          { class: "sp-sheet sp-pay" },
          h("button", { class: "sp-pay-close", "aria-label": "关闭", onclick: () => mask.remove() }, icon("close", 18)),
          h("div", { class: "sp-pay-to" }, `向${name}转账`),
          h("div", { class: "sp-pay-amt" }, Number.isFinite(cents) ? formatMoney(cents, cur2) : amount.value),
          h("div", { class: "sp-pay-row" }, h("span", null, "付款方式"), h("span", null, `零钱（剩余 ${formatMoney(w?.available ?? 0, cur2)}）`)),
          h(
            "button",
            {
              class: "sp-btn-primary sp-btn-green",
              onclick: async (e) => {
                const b = e.currentTarget;
                b.disabled = true;
                const r = await app.sendTransfer(personId, amount.value, remarkText, opId);
                b.disabled = false;
                mask.remove();
                if (!r.ok) return phone.toast(r.reason);
                back();
              }
            },
            "确认付款"
          )
        )
      );
      pane.el.append(mask);
    };
    btn.addEventListener("click", confirmPay);
    const el2 = h(
      "div",
      { class: "sp-app-screen sp-tf-screen" },
      nav(phone, ""),
      h(
        "div",
        { class: "sp-app-body" },
        h("div", { class: "sp-tf-head" }, s ? pav(s, personId, 52) : avatar("?", 52), h("div", { class: "sp-tf-to" }, `转账给 ${name}`)),
        w?.initialized ? h(
          "div",
          { class: "sp-tf-card" },
          h("div", { class: "sp-tf-label" }, "转账金额"),
          h("label", { class: "sp-tf-amount" }, h("span", { class: "sp-tf-cur" }, w.currency), amount),
          remarkBtn,
          btn,
          h("p", { class: "sp-hint sp-center" }, `零钱可用 ${formatMoney(w.available, w.currency)}`)
        ) : h("div", { class: "sp-tf-card" }, h("p", { class: "sp-hint" }, "还没有设置零钱的初始余额。"), h("button", { class: "sp-btn-primary sp-btn-green", onclick: () => pane.push(walletView) }, "去设置"))
      )
    );
    requestAnimationFrame(() => amount.focus());
    return { el: el2 };
  };
}
function transferDetailView(transferId) {
  return (phone) => {
    const app = phone.app;
    const body = h("div", { class: "sp-app-body sp-tf-detail" });
    const el2 = h("div", { class: "sp-app-screen sp-tf-screen" }, nav(phone, ""), body);
    const render = () => {
      const s = app.state;
      const t = s ? transferStates(s, app.chat()).get(transferId) : void 0;
      if (!s || !t) return body.replaceChildren(h("div", { class: "sp-empty" }, "这笔转账已不存在（可能剧情已回退）"));
      const cur2 = walletState(s, app.chat()).currency;
      const incoming = t.to === "user";
      const other = displayName(s, incoming ? t.from : t.to);
      const state = t.status === "pending" ? incoming ? "待你收款" : `待${other}收款` : t.status === "accepted" ? incoming ? "你已收款" : `${other}已收款` : incoming ? "已退还" : `${other}已退还`;
      body.replaceChildren(
        ...nn(
          h("div", { class: `sp-tf-state-ic${t.status === "accepted" ? " sp-ok" : t.status === "returned" ? " sp-back" : ""}` }),
          h("div", { class: "sp-tf-state" }, state),
          h("div", { class: "sp-tf-big" }, formatMoney(t.amount, cur2)),
          t.note ? h("div", { class: "sp-tf-note2" }, t.note) : null,
          incoming && t.status === "pending" ? h(
            "div",
            { class: "sp-tf-actions" },
            h("button", { class: "sp-btn-primary sp-btn-green", onclick: async () => (phone.toast((await app.respondTransfer(t.id, "accept")).ok ? "已收款，存入零钱" : "收款失败"), render()) }, "收款"),
            h("button", { class: "sp-link", onclick: async () => confirm(`把 ${formatMoney(t.amount, cur2)} 退还给${other}？`) && (phone.toast((await app.respondTransfer(t.id, "return")).ok ? "已退还" : "退还失败"), render()) }, "退还")
          ) : null,
          t.status === "accepted" && incoming ? h("div", { class: "sp-hint sp-center" }, "已存入零钱") : null,
          !incoming && t.status === "pending" ? h("div", { class: "sp-hint sp-center" }, "对方收款前，这笔钱在零钱里冻结；对方退还后自动解冻。") : null
        )
      );
    };
    render();
    return { el: el2, update: render };
  };
}
function walletView(phone) {
  const app = phone.app;
  const body = h("div", { class: "sp-app-body sp-form" });
  let tab = "balance";
  let month = "";
  const seg = h("div", { class: "sp-sq-seg sp-cal-seg" });
  const el2 = h("div", { class: "sp-app-screen" }, nav(phone, "钱包"), seg, body);
  const render = () => {
    const s = app.state;
    if (!s) return body.replaceChildren(h("div", { class: "sp-empty" }, "先在酒馆里打开一个聊天"));
    const w = walletState(s, app.chat());
    seg.classList.toggle("sp-hidden", !w.initialized);
    seg.replaceChildren(
      h("button", { class: tab === "balance" ? "sp-on" : "", onclick: () => (tab = "balance", render()) }, "零钱"),
      h("button", { class: tab === "bills" ? "sp-on" : "", onclick: () => (tab = "bills", render()) }, "账单")
    );
    if (w.initialized && tab === "bills") {
      const act = document.activeElement;
      if (act && body.contains(act) && act.tagName === "INPUT") return;
      return billsBody(phone, body, w.currency, month, (m) => (month = m, render()));
    }
    if (!w.initialized) {
      if (body.querySelector(".sp-wallet-init")) return;
      const amt = h("input", { class: "sp-field", inputmode: "decimal", placeholder: "例如 2000 或 0" });
      const cur2 = h("input", { class: "sp-field", value: "¥", maxlength: 4 });
      body.replaceChildren(
        h("div", { class: "sp-section-title sp-wallet-init" }, "设置初始余额"),
        h("p", { class: "sp-hint" }, "按角色卡或世界书的设定填写。只在这个聊天（分支）里设置一次，之后余额只会随转账和修正记录变化。"),
        h("label", { class: "sp-label" }, "初始余额", amt),
        h("label", { class: "sp-label" }, "货币符号", cur2),
        h("button", { class: "sp-btn-primary", onclick: async () => {
          const r = await app.initWallet(amt.value, cur2.value);
          phone.toast(r.ok ? "已设置" : r.reason);
          render();
        } }, "确定")
      );
      return;
    }
    body.replaceChildren(
      h(
        "div",
        { class: "sp-wallet-card" },
        h("div", { class: "sp-wallet-label" }, "零钱"),
        h("div", { class: "sp-wallet-amt" }, formatMoney(w.balance, w.currency)),
        h("div", { class: "sp-wallet-sub" }, `可用 ${formatMoney(w.available, w.currency)}`, w.frozen ? ` · 待对方领取 ${formatMoney(w.frozen, w.currency)}` : "")
      ),
      h("div", { class: "sp-section-title" }, "交易记录"),
      w.ledger.length ? h(
        "ul",
        { class: "sp-list sp-rounded" },
        w.ledger.map(
          (l) => h("li", null, h("div", { class: "sp-row sp-ledger" }, h("span", { class: "sp-ledger-label" }, l.label), h("span", { class: `sp-ledger-amt${l.delta > 0 ? " sp-income" : ""}${l.status === "frozen" ? " sp-frozen" : ""}` }, `${l.delta > 0 ? "+" : ""}${formatMoney(l.delta, w.currency)}`)))
        )
      ) : h("div", { class: "sp-empty" }, "暂无记录"),
      h(
        "button",
        {
          class: "sp-cell",
          onclick: async () => {
            const v = await sheet(phone, "修正余额", [{ label: "增减金额（减少写负数，如 -20）" }, { label: "修正原因" }], "记录修正");
            if (!v) return;
            const r = await app.adjustWallet(v[0] ?? "", v[1] ?? "");
            phone.toast(r.ok ? "已记录修正" : r.reason);
            render();
          }
        },
        "修正余额（留下修正记录）"
      ),
      h("p", { class: "sp-hint" }, "红包、转账、购物和退款都会自动记在这里；“账单”里按月份和分类统计。")
    );
  };
  render();
  return { el: el2, update: render };
}
function momentsBody(phone, rootEl) {
  const app = phone.app;
  const feed = h("div", { class: "sp-feed" });
  const user = app.state?.me?.nickname || names().user;
  const meName = h("span", { class: "sp-moments-name" }, user);
  const meAv = h("button", { class: "sp-moments-av", "aria-label": "我的资料", onclick: () => phone.meViewFactory && phone.creating.push(phone.meViewFactory) });
  const cover2 = h("div", { class: "sp-moments-cover", title: "更换封面：我 → 个人资料" }, h("div", { class: "sp-moments-me" }, meName, meAv));
  const el2 = h("div", { class: "sp-moments" }, cover2, feed);
  const syncCover = () => {
    const s = app.state;
    if (!s) return;
    meName.textContent = s.me?.nickname || names().user;
    meAv.replaceChildren(pav(s, "user", 64));
    void imageUrl(s.me?.cover).then((u) => {
      if (u) cover2.style.backgroundImage = `url("${u}")`;
      else cover2.style.removeProperty("background-image");
    });
  };
  let commentBar = null;
  const openComment = (m, replyTo) => {
    commentBar?.remove();
    const input = h("input", { class: "sp-input", placeholder: replyTo ? `回复 ${replyTo.name}` : "评论", "aria-label": "评论" });
    const submit = async () => {
      const t = input.value.trim();
      if (!t) return;
      const r = await app.comment(m.id, t, replyTo?.id);
      if (!r.ok) return phone.toast(r.reason);
      commentBar?.remove();
      commentBar = null;
    };
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        void submit();
      }
    });
    commentBar = h("div", { class: "sp-composer sp-comment-bar" }, input, h("button", { class: "sp-send", "aria-label": "发送评论", onclick: () => void submit() }, icon("send", 18)));
    rootEl.append(commentBar);
    input.focus();
  };
  const post = (m) => {
    const s = app.state;
    const name = (id) => id === "user" ? s.me?.nickname || names().user : displayName(s, id);
    const actionMenu = h("div", { class: "sp-moment-pop sp-hidden" });
    const liked = m.likes.includes("user");
    actionMenu.append(
      h("button", { onclick: () => (actionMenu.classList.add("sp-hidden"), void app.toggleLike(m.id)) }, icon("heart2", 15), liked ? "取消" : "赞"),
      h("button", { onclick: () => (actionMenu.classList.add("sp-hidden"), openComment(m)) }, icon("comment", 15), "评论"),
      h(
        "button",
        {
          onclick: () => {
            actionMenu.classList.add("sp-hidden");
            openShare(phone, { source: "moment", title: `${name(m.actor)}的朋友圈`, desc: [m.text, m.image ? `[图片：${m.image}]` : ""].filter(Boolean).join("\n"), author: name(m.actor), ref: m.id });
          }
        },
        icon("share", 15),
        "分享"
      ),
      h("button", { onclick: () => (actionMenu.classList.add("sp-hidden"), void app.addFav({ kind: "moment", title: `${name(m.actor)}的朋友圈`, desc: [m.text, m.image ? `[图片：${m.image}]` : ""].filter(Boolean).join("\n"), from: name(m.actor), ref: m.id }).then((r) => phone.toast(r.ok ? "已收藏" : r.reason))) }, icon("star", 15), "收藏"),
      m.actor === "user" ? h("button", { onclick: () => (actionMenu.classList.add("sp-hidden"), confirm("删除这条动态？只从你的手机移除。") && void app.deleteMessage(m.id)) }, icon("close", 13), "删除") : ""
    );
    return h(
      "article",
      { class: "sp-moment" },
      h("button", { class: "sp-moment-av", "aria-label": `${name(m.actor)}的资料`, onclick: () => m.actor === "user" ? phone.meViewFactory && phone.creating.push(phone.meViewFactory) : phone.personViewFactory && phone.creating.push(phone.personViewFactory(m.actor)) }, pav(s, m.actor, 42)),
      h(
        "div",
        { class: "sp-moment-main" },
        h("div", { class: "sp-moment-name" }, name(m.actor)),
        m.text ? h("div", { class: "sp-moment-text" }, m.text) : null,
        m.image ? h("div", { class: "sp-moment-img" }, icon("photo", 22), h("span", null, m.image)) : null,
        h(
          "div",
          { class: "sp-moment-meta" },
          h("span", null, m.visibility === "private" ? "仅自己可见" : ""),
          h("button", { class: "sp-moment-more", "aria-label": "点赞或评论", onclick: () => actionMenu.classList.toggle("sp-hidden") }, "··"),
          actionMenu
        ),
        m.likes.length || m.comments.length ? h(
          "div",
          { class: "sp-moment-box" },
          m.likes.length ? h("div", { class: "sp-moment-likes" }, icon("heart2", 13), h("span", null, m.likes.map(name).join("，"))) : null,
          m.comments.map((c) => {
            const target = c.replyTo ? m.comments.find((x) => x.eventId === c.replyTo) : void 0;
            return h(
              "button",
              { class: "sp-moment-comment", onclick: () => c.actor !== "user" && openComment(m, { id: c.eventId, name: name(c.actor) }) },
              h("b", null, name(c.actor)),
              target ? h("span", null, " 回复 ", h("b", null, name(target.actor))) : null,
              `：${c.text}`
            );
          })
        ) : null
      )
    );
  };
  const update = () => {
    const s = app.state;
    if (!s) return feed.replaceChildren(h("div", { class: "sp-empty" }, "先在酒馆里打开一个聊天"));
    syncCover();
    const list = visibleMoments(s, app.chat());
    feed.replaceChildren(...list.length ? list.map(post) : [h("div", { class: "sp-empty" }, "还没有动态。点右上角相机发一条吧。")]);
  };
  const compose2 = async () => {
    const v = await sheet(
      phone,
      "发朋友圈",
      [
        { label: "这一刻的想法", multiline: true },
        { label: "配图（可选，用文字描述）", placeholder: "例如：海边的日落" }
      ],
      "发表",
      { label: "仅自己可见", key: "private" }
    );
    if (!v) return;
    const r = await app.postMoment(v[0] ?? "", v[1] ?? "", v[2] === "private" ? "private" : "all");
    if (!r.ok) phone.toast(r.reason);
  };
  const refresh = () => {
    const wait = app.refreshWait({ moments: true });
    if (wait > 0) return phone.toast(`刷新冷却中，${Math.ceil(wait / 1e3)} 秒后再试`);
    void app.refresh({ moments: true });
  };
  update();
  return { el: el2, update, compose: compose2, refresh };
}
var seenKey = () => `stphone:moments-seen:${chatKey()}`;
function newMomentsCount(a, chat) {
  let seen = 0;
  try {
    seen = Number(localStorage.getItem(seenKey()) ?? 0);
  } catch {
  }
  return visibleMoments(a, chat).filter((m) => m.actor !== "user" && m.seq > seen).length;
}
function momentsView(phone) {
  const app = phone.app;
  const scroller = h("div", { class: "sp-app-body" });
  const el2 = h("div", { class: "sp-app-screen" });
  const mb = momentsBody(phone, el2);
  scroller.append(mb.el);
  el2.append(
    nav(
      phone,
      "朋友圈",
      h("button", { class: "sp-nav-btn", title: "刷新朋友圈（调用一次模型）", "aria-label": "刷新朋友圈", onclick: () => mb.refresh() }, icon("refresh")),
      h("button", { class: "sp-nav-btn", title: "发朋友圈", "aria-label": "发朋友圈", onclick: () => mb.compose() }, icon("photo"))
    ),
    scroller
  );
  const markSeen = () => {
    const s = app.state;
    if (!s) return;
    const max = Math.max(0, ...visibleMoments(s, app.chat()).map((m) => m.seq));
    try {
      localStorage.setItem(seenKey(), String(max));
    } catch {
    }
  };
  markSeen();
  return {
    el: el2,
    update: () => {
      mb.update();
      if (phone.paneVisible(phone.creating)) markSeen();
    },
    personId: "moments"
  };
}
function billsBody(phone, body, currency, month, setMonth) {
  const app = phone.app;
  const s = app.state;
  const rows = billRows(s, app.chat());
  const months = [.../* @__PURE__ */ new Set([monthKey(storyNow(s, app.chat()).minutes), ...rows.map((r) => monthKey(r.at))])].sort().reverse();
  const m = month && months.includes(month) ? month : months[0];
  const sum = monthSummary(rows, m);
  const money = (c) => formatMoney(c, currency);
  const budget = s.bills?.budget;
  const max = Math.max(1, ...sum.cats.map((c) => c[1]));
  let kind = "out";
  let cat = BILL_CATS[0];
  const amt = h("input", { class: "sp-field", inputmode: "decimal", placeholder: "金额，例如 12.5" });
  const note = h("input", { class: "sp-field", placeholder: "备注（可选），例如 食堂午饭" });
  const also = h("input", { type: "checkbox", class: "sp-check" });
  const cats = h("div", { class: "sp-cal-kinds" });
  const drawCats = () => cats.replaceChildren(...BILL_CATS.map((c) => h("button", { class: `sp-chip${c === cat ? " sp-on" : ""}`, onclick: () => (cat = c, drawCats()) }, c)));
  drawCats();
  const kinds = h("div", { class: "sp-cal-kinds" });
  const drawKinds = () => kinds.replaceChildren(h("button", { class: `sp-chip${kind === "out" ? " sp-on" : ""}`, onclick: () => (kind = "out", drawKinds()) }, "支出"), h("button", { class: `sp-chip${kind === "in" ? " sp-on" : ""}`, onclick: () => (kind = "in", drawKinds()) }, "收入"));
  drawKinds();
  const [y, mo] = m.split("-");
  body.replaceChildren(
    ...nn(
      h("div", { class: "sp-shop-cats" }, months.map((x) => h("button", { class: `sp-chip${x === m ? " sp-on" : ""}`, onclick: () => setMonth(x) }, `${x.split("-")[0]}年${Number(x.split("-")[1])}月`))),
      h(
        "div",
        { class: "sp-wallet-card sp-bill-card" },
        h("div", { class: "sp-wallet-label" }, `${y}年${Number(mo)}月 支出`),
        h("div", { class: "sp-wallet-amt" }, money(sum.out)),
        h("div", { class: "sp-wallet-sub" }, `收入 ${money(sum.inc)}${budget ? ` · 预算 ${money(budget)}，${sum.out > budget ? `超出 ${money(sum.out - budget)}` : `还剩 ${money(budget - sum.out)}`}` : ""}`),
        budget ? h("div", { class: "sp-w-bar" }, h("i", { style: { width: `${Math.min(100, sum.out / budget * 100)}%`, background: sum.out > budget ? "#e5484d" : "" } })) : null
      ),
      sum.cats.length ? h(
        "div",
        { class: "sp-bill-cats" },
        sum.cats.map(([c, v]) => h("div", { class: "sp-bill-cat" }, h("span", null, c), h("i", null, h("b", { style: { width: `${v / max * 100}%` } })), h("span", null, money(v))))
      ) : null,
      h("div", { class: "sp-section-title" }, "记一笔（手机外的花销，比如现金、线下吃饭）"),
      h("div", { class: "sp-bill-form" }, kinds, cats, amt, note, h("label", { class: "sp-check-row" }, also, "同时从钱包余额里加减（会留一条修正记录）"), h(
        "button",
        {
          class: "sp-btn-primary",
          onclick: async () => {
            const r = await app.addBill(amt.value, kind, cat, note.value, also.checked);
            phone.toast(r.ok ? "已记下" : r.reason);
          }
        },
        "记下"
      )),
      h("div", { class: "sp-section-title" }, "明细"),
      sum.rows.length ? h(
        "ul",
        { class: "sp-list sp-rounded" },
        sum.rows.map(
          (r) => h(
            "li",
            null,
            h(
              "div",
              { class: "sp-row sp-ledger" },
              h("span", { class: "sp-ledger-label" }, h("span", { class: "sp-bill-tag" }, r.cat), r.label),
              h("span", { class: `sp-ledger-amt${r.amount > 0 ? " sp-income" : ""}` }, `${r.amount > 0 ? "+" : ""}${money(r.amount)}`),
              r.manual ? h("button", { class: "sp-mini-btn", onclick: () => confirm("删除这条记账？（钱包余额不会自动改回）") && void app.removeBill(r.id) }, "删除") : null
            )
          )
        )
      ) : h("div", { class: "sp-empty" }, "这个月还没有记录"),
      h("button", { class: "sp-cell", onclick: async () => {
        const v = await sheet(phone, "每月预算", [{ label: "金额（留空取消预算）", value: budget ? String(budget / 100) : "" }], "保存");
        if (!v) return;
        const r = await app.setBudget(v[0] ?? "");
        phone.toast(r.ok ? "已保存" : r.reason);
      } }, "设置每月预算"),
      h("p", { class: "sp-hint" }, "账单直接读钱包的流水，不会重复记；手动记的默认不改余额，勾选后才会同时修正余额。")
    )
  );
}

// src/ui/calls-app.ts
var RESULT_LABEL = { done: "", missed: "未接", declined: "已拒接", cancelled: "已取消", unreachable: "未打通" };
function resultText(c) {
  if (c.result === "done") return c.secs ? fmtSecs(c.secs) : "已通话";
  if (c.caller === "user") return c.result === "missed" ? "对方未接" : c.result === "declined" ? "对方已拒接" : RESULT_LABEL[c.result];
  return c.result === "declined" ? "你拒接了" : RESULT_LABEL[c.result];
}
function callsApp(phone) {
  const pane = phone.creating;
  const app = phone.app;
  const wide = pane.width >= WIDE;
  let tab = "recent";
  const seg = h("div", { class: "sp-sq-seg sp-cal-seg" });
  const body = h("div", { class: "sp-app-body sp-cl" });
  const side = wide ? split(phone, pane, () => h("div", { class: "sp-empty" }, "选一条通话记录")) : null;
  const open = (f) => side ? side.open(f, { replace: true }) : void pane.push(f);
  const master = h("div", { class: "sp-master" }, nav(phone, "电话"), seg, body);
  const el2 = h("div", { class: `sp-app-screen${wide ? " sp-two-col" : ""}` }, master, side?.el ?? null);
  const callBtns = (pid) => h(
    "span",
    { class: "sp-cl-btns" },
    h("button", { class: "sp-cl-dial", "aria-label": "语音通话", title: "语音通话", onclick: (e) => (e.stopPropagation(), placeCall(phone, pid, "voice")) }, icon("phone", 17)),
    h("button", { class: "sp-cl-dial", "aria-label": "视频通话", title: "视频通话", onclick: (e) => (e.stopPropagation(), placeCall(phone, pid, "video")) }, icon("video", 17))
  );
  const render = () => {
    const s = app.state;
    if (!s) return body.replaceChildren(h("div", { class: "sp-empty" }, "先在酒馆里打开一个聊天"));
    app.markCallsSeen();
    const { calls, now: now2 } = app.calls();
    const vms = calls.filter((c) => c.voicemail && c.voicemail.who === "them");
    seg.replaceChildren(
      h("button", { class: tab === "recent" ? "sp-on" : "", onclick: () => (tab = "recent", render()) }, "最近通话"),
      h("button", { class: tab === "contacts" ? "sp-on" : "", onclick: () => (tab = "contacts", render()) }, "通讯录"),
      h("button", { class: tab === "voicemail" ? "sp-on" : "", onclick: () => (tab = "voicemail", render()) }, `留言${vms.length ? ` · ${vms.length}` : ""}`)
    );
    const row = (c) => {
      const missed = c.caller !== "user" && c.result !== "done";
      return h(
        "li",
        null,
        h(
          "button",
          { class: `sp-cl-row${missed ? " sp-cl-missed" : ""}`, onclick: () => open(callDetailView(c.id)) },
          pav(s, c.with, 40),
          h(
            "span",
            { class: "sp-cl-main" },
            h("b", null, displayName(s, c.with)),
            h("small", null, icon(c.caller === "user" ? "callout" : "callin", 12), icon(c.kind === "video" ? "video" : "phone", 12), resultText(c), c.voicemail ? " · 有留言" : "", c.summary ? ` · ${c.summary}` : "")
          ),
          h("time", null, chatTimeLabel(c.at, now2)),
          callBtns(c.with)
        )
      );
    };
    if (tab === "contacts") {
      const people = Object.values(s.people).filter((p) => s.contacts[p.id] && !p.status);
      body.replaceChildren(
        people.length ? h("ul", { class: "sp-cl-list" }, people.map((p) => h("li", null, h("div", { class: "sp-cl-row" }, pav(s, p.id, 40), h("span", { class: "sp-cl-main" }, h("b", null, displayName(s, p.id)), h("small", null, s.contacts[p.id]?.blocked ? "已拉黑" : p.signature ?? "")), callBtns(p.id))))) : h("div", { class: "sp-empty" }, "还没有联系人。在“消息”里添加联系人后就能打电话。")
      );
      return;
    }
    const list = tab === "voicemail" ? vms : calls;
    body.replaceChildren(
      list.length ? h("ul", { class: "sp-cl-list" }, list.map(row)) : h("div", { class: "sp-empty" }, tab === "voicemail" ? "没有留言。没接到的来电，对方留了话会在这里。" : "还没有通话记录。在“通讯录”里点电话或视频图标打给 TA；TA 也可能按性格和处境打给你。"),
      h("p", { class: "sp-hint" }, "通话内容由模型按人物此刻的状态生成：在上课、在忙、睡着了可能不接。挂断后，这通电话会告诉正文。")
    );
  };
  render();
  return {
    el: el2,
    update: () => {
      render();
      side?.update();
    },
    destroy: () => side?.destroy(),
    ...side ? { showDetail: (f) => side.open(f) } : {}
  };
}
function callDetailView(id) {
  return (phone) => {
    const app = phone.app;
    const body = h("div", { class: "sp-app-body sp-cl-detail" });
    const el2 = h("div", { class: "sp-app-screen" }, nav(phone, "通话详情"), body);
    const render = () => {
      const s = app.state;
      if (!s) return;
      const c = app.calls().calls.find((x) => x.id === id);
      if (!c) return body.replaceChildren(h("div", { class: "sp-empty" }, "这条记录已失效（剧情回退了）"));
      const name = displayName(s, c.with);
      body.replaceChildren(
        ...nn(
          h("div", { class: "sp-cl-head" }, pav(s, c.with, 72), h("b", null, name), h("small", null, `${c.caller === "user" ? "呼出" : "呼入"}${c.kind === "video" ? "视频" : "语音"}通话 · ${resultText(c)}`)),
          h(
            "div",
            { class: "sp-api-row sp-cl-actions" },
            h("button", { class: "sp-btn-primary", onclick: () => placeCall(phone, c.with, "voice") }, icon("phone", 15), " 语音"),
            h("button", { class: "sp-btn-plain", onclick: () => placeCall(phone, c.with, "video") }, icon("video", 15), " 视频")
          ),
          c.voicemail ? h("div", { class: "sp-cl-vm" }, h("div", { class: "sp-label" }, icon("voicemail", 14), c.voicemail.who === "user" ? " 你的留言" : ` ${name}的留言`), h("p", null, c.voicemail.text)) : null,
          c.summary ? h("p", { class: "sp-hint" }, `正文里的通话：${c.summary}`) : null,
          c.lines.length ? h("div", { class: "sp-section-title" }, "通话内容") : null,
          c.lines.length ? h("div", { class: "sp-call-log sp-cl-transcript" }, c.lines.map((l) => h("div", { class: `sp-call-line sp-call-${l.who}` }, l.text))) : null
        )
      );
    };
    render();
    return { el: el2, update: render };
  };
}
var active = null;
function placeCall(phone, pid, kind) {
  if (active) return phone.toast("正在通话中");
  callScreen(phone, { with: pid, kind, caller: "user" });
}
function installCallWatcher(phone) {
  const app = phone.app;
  const shown2 = /* @__PURE__ */ new Set();
  const check = () => {
    if (!app.state) return;
    const { ringing, expired } = app.calls();
    if (expired.length) void app.expireRings();
    if (!ringing || shown2.has(ringing.ringId) || active) return;
    shown2.add(ringing.ringId);
    if (!app.claimRing(ringing.ringId)) return;
    const name = displayName(app.state, ringing.from);
    if (!phone.visible) phone.notify(name, ringing.kind === "video" ? "邀请你视频通话…" : "来电…", () => {
    }, "电话");
    callScreen(phone, { with: ringing.from, kind: ringing.kind, caller: ringing.from, ring: ringing });
  };
  const off = app.onChange(check);
  const timer = setInterval(check, 5e3);
  check();
  return () => {
    off();
    clearInterval(timer);
  };
}
function callScreen(phone, o) {
  const app = phone.app;
  const s = app.state;
  if (!s) return;
  const name = displayName(s, o.with);
  let phase = o.ring ? "incoming" : "dialing";
  const lines = [];
  let secs = 0;
  let startedAt = 0;
  let muted = false;
  let speaker = false;
  let camOff = false;
  let busy = false;
  let closed = false;
  let lastErr = "";
  let sound = "";
  let view = "";
  const timers = [];
  const later = (ms, f) => timers.push(setTimeout(() => !closed && f(), ms));
  const status = h("div", { class: "sp-call-status" });
  const caption = h("div", { class: "sp-call-caption" });
  const log = h("div", { class: "sp-call-log" });
  const input = h("textarea", { class: "sp-field sp-call-input", rows: 1, placeholder: "说点什么……（回车发送）" });
  const vmInput = h("textarea", { class: "sp-field sp-call-input", rows: 2, placeholder: "留言（可选）：对方看到未接来电时会听到" });
  const bar = h("div", { class: "sp-call-bar" });
  const ctrls = h("div", { class: "sp-call-ctrls" });
  const el2 = h(
    "div",
    { class: "sp-call", dataset: { kind: o.kind, phase }, role: "dialog", "aria-label": `${o.kind === "video" ? "视频" : "语音"}通话：${name}` },
    h("div", { class: "sp-call-bg" }, pav(s, o.with, 200)),
    h(
      "div",
      { class: "sp-call-inner" },
      h("div", { class: "sp-call-top" }, h("div", { class: "sp-call-av" }, pav(s, o.with, o.kind === "video" ? 56 : 96)), h("div", { class: "sp-call-name" }, name), status),
      o.kind === "video" ? h("div", { class: "sp-call-self" }) : null,
      caption,
      log,
      bar,
      ctrls
    )
  );
  const selfTile = el2.querySelector(".sp-call-self");
  active = { el: el2, ...o.ring ? { ringId: o.ring.ringId } : {} };
  phone.overlay(el2);
  const setPhase = (p) => {
    phase = p;
    el2.dataset.phase = p;
    draw();
  };
  const tick = setInterval(() => {
    if (phase === "connected") {
      secs = Math.round((Date.now() - startedAt) / 1e3);
      status.textContent = fmtSecs(secs);
    }
  }, 500);
  const close = (ms = 1400) => {
    if (phase !== "ended") setPhase("ended");
    later(ms, () => {
      closed = true;
      clearInterval(tick);
      for (const t of timers) clearTimeout(t);
      el2.classList.add("sp-call-out");
      setTimeout(() => el2.remove(), 260);
      active = null;
    });
  };
  const addLine = (l) => {
    lines.push(l);
    log.append(h("div", { class: `sp-call-line sp-call-${l.who}` }, l.text));
    log.scrollTop = log.scrollHeight;
  };
  const speak = async (said) => {
    for (const t of said) {
      if (closed || phase !== "connected") return;
      const dots = h("div", { class: "sp-call-line sp-call-them sp-call-typing" }, "…");
      log.append(dots);
      log.scrollTop = log.scrollHeight;
      await new Promise((r) => setTimeout(r, Math.min(2400, 500 + t.length * 55)));
      dots.remove();
      if (closed || phase !== "connected") return;
      addLine({ who: "them", text: t });
    }
  };
  const takeExtras = (j) => {
    sound = cleanSpoken(String(j.sound ?? ""));
    if (o.kind === "video") view = String(j.view ?? "").trim().slice(0, 120) || view;
    caption.replaceChildren(...nn(view ? h("div", { class: "sp-call-view" }, icon("video", 12), view) : null, sound ? h("div", { class: "sp-call-sound" }, sound) : null));
  };
  const saidOf = (j) => {
    const raw = Array.isArray(j.lines) ? j.lines : j.line ? [j.line] : j.text ? [j.text] : [];
    return raw.map((x) => cleanSpoken(String(x ?? ""))).filter(Boolean).slice(0, 4);
  };
  const finish = async (result, extra = {}) => {
    if (phase === "ended") return;
    setPhase("ended");
    status.textContent = result === "done" ? `通话结束 ${fmtSecs(secs)}` : result === "cancelled" ? "已取消" : status.textContent;
    const r = await app.logCall({ caller: o.caller, with: o.with, kind: o.kind, result, secs, lines, ...o.ring ? { ring: o.ring.ringId } : {}, ...extra });
    if (!r.ok) phone.toast(r.reason);
    close();
  };
  const connect = (first, j = {}) => {
    startedAt = Date.now();
    setPhase("connected");
    status.textContent = "00:00";
    takeExtras(j);
    void speak(first);
  };
  const talk = async () => {
    if (busy || phase !== "connected") return;
    busy = true;
    lastErr = "";
    draw();
    const j = await app.callAsk({ with: o.with, kind: o.kind, phase: "talk", caller: o.caller, lines, userCamOff: camOff });
    busy = false;
    if (closed || phase !== "connected") return;
    if (typeof j === "string") {
      lastErr = j;
      return draw();
    }
    takeExtras(j);
    draw();
    await speak(saidOf(j));
    if (j.end === true && phase === "connected") {
      status.textContent = "对方挂断了";
      later(900, () => void finish("done"));
    }
  };
  const sendLine = (t) => {
    const text = t.trim().slice(0, 300);
    if (!text || phase !== "connected") return;
    if (muted) return phone.toast("你开了静音，对方听不到");
    addLine({ who: "user", text });
    input.value = "";
    void talk();
  };
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      sendLine(input.value);
    }
  });
  const btn = (label, glyph, on, f, cls = "") => h("button", { class: `sp-call-btn${on ? " sp-on" : ""}${cls ? ` ${cls}` : ""}`, "aria-label": label, onclick: f }, h("span", null, icon(glyph, 24)), h("small", null, label));
  const hang = (label = "挂断") => btn(label, "phone", false, () => hangUp(), "sp-call-hang");
  const hangUp = () => {
    if (phase === "connected") return void finish("done");
    if (phase === "dialing") return void finish("cancelled");
    if (phase === "noanswer") return void finish("missed", vmInput.value.trim() ? { voicemail: { who: "user", text: vmInput.value.trim() } } : {});
    if (phase === "incoming") return void finish("declined", o.ring?.voicemail ? { voicemail: { who: "them", text: o.ring.voicemail } } : {});
  };
  function draw() {
    if (selfTile) selfTile.replaceChildren(camOff ? h("small", null, "摄像头已关") : pav(s, "user", 56));
    if (phase === "incoming") {
      status.textContent = o.kind === "video" ? "邀请你视频通话…" : "来电…";
      bar.replaceChildren();
      ctrls.replaceChildren(btn("拒绝", "phone", false, () => hangUp(), "sp-call-hang"), btn("接听", o.kind === "video" ? "video" : "phone", false, () => connect([o.ring.open]), "sp-call-accept"));
      return;
    }
    if (phase === "dialing") {
      bar.replaceChildren();
      ctrls.replaceChildren(btn("静音", "micoff", muted, () => (muted = !muted, draw())), hang("取消"), btn(o.kind === "video" ? "摄像头" : "扬声器", o.kind === "video" ? "camera" : "speaker", o.kind === "video" ? !camOff : speaker, () => (o.kind === "video" ? camOff = !camOff : speaker = !speaker, draw())));
      return;
    }
    if (phase === "noanswer") {
      bar.replaceChildren(vmInput);
      ctrls.replaceChildren(btn("留言并挂断", "voicemail", false, () => hangUp(), "sp-call-accept"), btn("直接挂断", "phone", false, () => (vmInput.value = "", hangUp()), "sp-call-hang"));
      return;
    }
    if (phase === "ended") {
      bar.replaceChildren();
      ctrls.replaceChildren();
      return;
    }
    bar.replaceChildren(
      ...nn(
        lastErr ? h("div", { class: "sp-call-err" }, lastErr, h("button", { class: "sp-mini-btn", onclick: () => void talk() }, "重试")) : null,
        busy ? h("div", { class: "sp-call-wait" }, `${name}正在说…`) : null,
        h("div", { class: "sp-call-quick" }, ["嗯", "……", "你说", "等一下"].map((q) => h("button", { class: "sp-chip", onclick: () => sendLine(q) }, q))),
        h("div", { class: "sp-call-say" }, input, h("button", { class: "sp-call-send", "aria-label": "说", onclick: () => sendLine(input.value) }, icon("send", 18)))
      )
    );
    ctrls.replaceChildren(
      btn(muted ? "取消静音" : "静音", "micoff", muted, () => (muted = !muted, draw())),
      o.kind === "video" ? btn(camOff ? "开摄像头" : "关摄像头", "camera", !camOff, () => (camOff = !camOff, draw())) : btn("扬声器", "speaker", speaker, () => (speaker = !speaker, draw())),
      hang()
    );
  }
  draw();
  if (o.ring) {
    const left = Math.max(3e3, RING_MS - (Date.now() - o.ring.createdAt));
    later(left, () => {
      if (phase !== "incoming") return;
      status.textContent = "未接来电";
      void finish("missed", o.ring.voicemail ? { voicemail: { who: "them", text: o.ring.voicemail } } : {});
      const root = phone.appRoot?.("phone");
      phone.notify(name, o.ring.voicemail ? `未接来电 · 留言：${o.ring.voicemail}` : "未接来电", () => void (root && phone.openApp("phone", root)), "电话");
    });
    return;
  }
  const block = app.callBlocker(o.with);
  if (block) {
    status.textContent = block;
    if (s.people[o.with] && s.contacts[o.with] && !s.contacts[o.with].blocked) later(1800, () => void finish("unreachable"));
    else close(1800);
    return;
  }
  status.textContent = o.kind === "video" ? "正在等待对方接受邀请…" : "正在呼叫…";
  const t0 = Date.now();
  void app.callAsk({ with: o.with, kind: o.kind, phase: "pickup", caller: "user", lines: [], userCamOff: camOff }).then((j) => {
    if (closed || phase !== "dialing") return;
    const wait = Math.max(0, 2500 + Math.random() * 2500 - (Date.now() - t0));
    later(wait, () => {
      if (phase !== "dialing") return;
      if (typeof j === "string") {
        status.textContent = `呼叫失败：${j}`;
        return close(2200);
      }
      const answer = String(j.answer ?? "").toLowerCase();
      if (answer === "yes") return connect(saidOf(j).length ? saidOf(j) : ["喂？"], j);
      if (answer === "decline") {
        status.textContent = "对方已挂断";
        return void finish("declined", { after: String(j.after ?? "") });
      }
      later(2500 + Math.random() * 2500, () => {
        if (phase !== "dialing") return;
        status.textContent = "无人接听";
        setPhase("noanswer");
      });
    });
  });
}

// src/ui/receipts.ts
var HOST_CLASS = "stphone-receipt-host";
var TYPES2 = ["dm.send", "group.send", "transfer.send", "moment.post", "redpacket.send"];
function renderReceipts(app, enabled) {
  const chatEl = document.getElementById("chat");
  if (!chatEl) return;
  const s = app.state;
  const view = s ? app.chat() : null;
  const groups = s && view ? groupStates(s, view) : /* @__PURE__ */ new Map();
  const transfers = s && view ? transferStates(s, view) : /* @__PURE__ */ new Map();
  for (const mes of Array.from(chatEl.querySelectorAll(".mes[mesid]"))) {
    mes.querySelector(`:scope .${HOST_CLASS}`)?.remove();
    if (!enabled || !s || !view) continue;
    const msg = messageAt(Number(mes.getAttribute("mesid")));
    if (!msg?.stphone_mid || msg.is_user) continue;
    const anchor = { mid: String(msg.stphone_mid), swipe: Number(msg.swipe_id ?? 0) };
    const events = s.events.filter(
      (e) => TYPES2.includes(e.type) && e.source.kind === "reply" && e.source.anchor?.mid === anchor.mid && e.source.anchor?.swipe === anchor.swipe && (e.status === "committed" || e.status === "needs_info") && !s.revokedEvents.includes(e.id) && isAnchorActive(e.source.anchor, view)
    );
    if (!events.length) continue;
    const byConv = /* @__PURE__ */ new Map();
    for (const e of events) {
      const key = e.payload.group ? `g:${String(e.payload.group)}` : e.type === "moment.post" ? `m:${e.id}` : `d:${e.actor === "user" ? String(e.payload.to) : e.actor}`;
      byConv.set(key, [...byConv.get(key) ?? [], e]);
    }
    const cards = [...byConv].map(([key, evs]) => {
      const kind = key[0];
      const id = key.slice(2);
      const title = kind === "g" ? groups.get(id)?.name ?? "群聊" : kind === "m" ? `${displayName(s, evs[0].actor)} 的朋友圈` : displayName(s, id);
      const seed = kind === "d" ? s.people[id]?.name ?? title : title;
      const line = (e) => {
        const after = e.status === "needs_info" ? "待确认，尚未发送" : e.origin !== "extracted" ? "这段正文之后收到" : "";
        let content;
        if (e.type === "transfer.send") {
          const t = transfers.get(String(e.payload.transfer));
          const st = e.status === "needs_info" ? "待确认" : !t ? "" : t.status === "pending" ? "待领取" : t.status === "accepted" ? "已收款" : "已退还";
          content = h("div", { class: "spr-transfer" }, h("b", null, formatMoney(Number(e.payload.amount))), h("span", null, `转账 · ${st}`));
        } else if (e.type === "redpacket.send") {
          content = h("div", { class: "spr-transfer spr-packet" }, h("b", null, String(e.payload.note ?? "红包")), h("span", null, "红包"));
        } else if (e.type === "moment.post") {
          content = h("div", { class: "spr-bubble" }, String(e.payload.text ?? ""), e.payload.image ? `
[图片：${String(e.payload.image)}]` : "");
        } else {
          content = h("div", { class: "spr-bubble" }, richLabel(e.payload));
        }
        return h(
          "div",
          { class: `spr-msg ${e.actor === "user" ? "spr-mine" : "spr-other"}` },
          kind === "g" && e.actor !== "user" ? h("div", { class: "spr-sender" }, displayName(s, e.actor)) : null,
          content,
          after ? h("div", { class: `spr-note${e.status === "needs_info" ? "" : " spr-after"}` }, after) : null
        );
      };
      return h(
        "div",
        { class: "stphone-receipt", role: "figure", "aria-label": `手机：${title}` },
        h("div", { class: "spr-head" }, h("span", { class: "spr-av", style: { background: avatarColor(seed) } }, Array.from(title)[0] ?? "?"), h("span", { class: "spr-name" }, title)),
        h("div", { class: "spr-body" }, evs.map(line))
      );
    });
    const hostEl = h("div", { class: HOST_CLASS }, cards);
    const text = mes.querySelector(".mes_text");
    if (text) text.after(hostEl);
    else mes.querySelector(".mes_block")?.append(hostEl);
  }
}

// src/index.ts
function init() {
  window.__stphone?.destroy();
  const c = ctx();
  const settings = getSettings(DEFAULT_SETTINGS);
  if ((settings.themeRev ?? 0) < 2) {
    const old = settings.theme;
    settings.theme = { ...structuredClone(DEFAULT_THEME), chatBgImage: old.chatBgImage, mineImage: old.mineImage, otherImage: old.otherImage, charm: old.charm, caseEars: old.caseEars, font: old.font };
    settings.themeRev = 2;
    settings.scale = 0;
    settings.pos = null;
    saveSettings();
  }
  setImageLoader(imageUrl);
  const app = new PhoneApp(settings);
  const phone = new Phone(app, settings);
  phone.home = homeView;
  phone.lockView = lockView;
  phone.personViewFactory = personView;
  phone.meViewFactory = meViewFactory;
  phone.appMeta = appMeta;
  useHomeSettings(() => settings.home);
  const offCalls = installCallWatcher(phone);
  const offMusic = installMusic(phone);
  if (!settings.datingAsked) {
    settings.datingApp = true;
    settings.datingAsked = true;
  }
  phone.appRoot = appRoot;
  phone.openAppearance = () => {
    if (phone.locked) phone.unlock();
    const pane = phone.openApp("settings", settingsView);
    pane.popToRoot();
    phone.openDetail(pane, settingsPage("look"));
  };
  let seen = null;
  let seenKey2 = "";
  const checkNew = () => {
    const s = app.state;
    if (!s || !app.store) {
      seen = null;
      return;
    }
    const view = app.chat();
    const types = ["dm.send", "group.send", "transfer.send", "redpacket.send", "pat", "moment.comment", "moment.like", "person.evolve"];
    const incoming = s.events.filter((e) => types.includes(e.type) && e.actor !== "user" && isEventEffective(s, e, view));
    if (!seen || seenKey2 !== app.store.chatKey) {
      seen = new Set(incoming.map((e) => e.id));
      seenKey2 = app.store.chatKey;
      return;
    }
    const fresh = incoming.filter((e) => !seen.has(e.id));
    for (const e of fresh) seen.add(e.id);
    const groups = groupStates(s, view);
    const myPosts = new Set(s.events.filter((e) => e.type === "moment.post" && e.actor === "user").map((e) => e.id));
    const show = fresh.filter((e) => {
      if (e.type === "person.evolve") return true;
      if (e.type.startsWith("moment.")) return myPosts.has(String(e.payload.post)) && !phone.isConvOpen("moments");
      if (e.type === "pat" && e.payload.target !== "user") return false;
      const key = e.payload.group ? String(e.payload.group) : e.actor;
      return !s.contacts[e.actor]?.muted && !phone.isConvOpen(key);
    });
    const last = show.at(-1);
    if (!settings.banners || !last) return;
    const more = show.length > 1 ? `（共 ${show.length} 条新通知）` : "";
    if (last.type === "person.evolve") {
      const pid = String(last.payload.person);
      phone.notify(displayName(s, pid), `人设有了变化：${String(last.payload.basis ?? "")}`, () => phone.openApp("messages", appRoot("messages")).push(personView(pid)), "通讯录");
      return;
    }
    if (last.type.startsWith("moment.")) {
      const text2 = last.type === "moment.like" ? "赞了你的动态" : `评论：${String(last.payload.text ?? "")}`;
      phone.notify(displayName(s, last.actor), text2 + more, () => openMoments(phone), "朋友圈");
      return;
    }
    const isGroup = !!last.payload.group;
    const body = last.type === "transfer.send" ? `[转账] ${formatMoney(Number(last.payload.amount))}` : last.type === "redpacket.send" ? `[红包] ${String(last.payload.note ?? "")}` : last.type === "pat" ? "拍了拍你" : richLabel(last.payload, false);
    const title = isGroup ? groups.get(String(last.payload.group))?.name ?? "群聊" : displayName(s, last.actor);
    const text = isGroup ? `${displayName(s, last.actor)}：${body}` : body;
    phone.notify(title, text + more, () => openConversation(phone, isGroup ? String(last.payload.group) : last.actor, isGroup));
  };
  const ev = c.eventSource;
  const T = c.eventTypes;
  const offs = [];
  const on = (name, fn) => {
    if (!name) return;
    ev.on(name, fn);
    offs.push(() => ev.removeListener(name, fn));
  };
  let receiptTimer;
  const receipts = () => {
    clearTimeout(receiptTimer);
    receiptTimer = setTimeout(() => {
      try {
        renderReceipts(app, settings.receipts);
      } catch (e) {
        console.error("[stphone] 回执渲染失败", e);
      }
    }, 50);
  };
  let lastStatus = app.status;
  const syncTime = () => {
    const s = app.state;
    const t = s ? storyNow(s, app.chat()) : null;
    phone.setTime(timeStr(parts(t ? t.minutes : realMinutes())));
  };
  const clockTimer = setInterval(syncTime, 3e4);
  app.onChange(() => {
    syncTime();
    phone.update();
    checkNew();
    const s = app.state;
    phone.refreshLauncher(s ? totalUnread(s, app.chat()) : 0);
    receipts();
    if (app.status !== lastStatus) {
      lastStatus = app.status;
      if (app.status.kind === "info" && phone.visible) phone.toast(app.status.text);
      if (app.status.kind === "error") {
        if (phone.visible) phone.toast(app.status.text, 4e3);
        else globalThis.toastr?.warning?.(app.status.text, "特蕾莎小手机");
      }
    }
  });
  on(T.CHAT_CHANGED, () => {
    app.loadChat();
    phone.rebuild(false);
    receipts();
  });
  on(T.GENERATION_STARTED, (type, opts, dryRun) => app.onGenerationStarted(type, opts, dryRun));
  on(T.MESSAGE_RECEIVED, (index, type) => void app.onMessageReceived(Number(index), type));
  for (const name of [T.CHARACTER_MESSAGE_RENDERED, T.MESSAGE_SWIPED, T.MESSAGE_UPDATED, T.MESSAGE_EDITED, T.MESSAGE_DELETED, T.MORE_MESSAGES_LOADED]) {
    on(name, () => {
      phone.update();
      receipts();
    });
  }
  const menu = document.getElementById("extensionsMenu");
  const menuItem = document.createElement("div");
  menuItem.className = "list-group-item flex-container flexGap5 interactable";
  menuItem.tabIndex = 0;
  menuItem.textContent = "特蕾莎小手机";
  menuItem.title = "打开/收起特蕾莎小手机（Alt+P）";
  menuItem.addEventListener("click", () => phone.toggle());
  menu?.append(menuItem);
  try {
    c.SlashCommandParser.addCommandObject(
      c.SlashCommand.fromProps({
        name: "phone",
        helpString: "特蕾莎小手机：show 打开，hide 收起，toggle 切换，reset 复位位置",
        unnamedArgumentList: [c.SlashCommandArgument.fromProps({ description: "show / hide / toggle / reset", typeList: [c.ARGUMENT_TYPE.STRING], isRequired: false })],
        callback: (_args, value) => {
          const v = String(value ?? "toggle").trim();
          if (v === "show") phone.show();
          else if (v === "hide") phone.hide();
          else if (v === "reset") {
            phone.resetPosition();
            phone.show();
          } else phone.toggle();
          return "";
        }
      })
    );
  } catch (e) {
    console.warn("[stphone] 斜杠命令注册失败", e);
  }
  app.loadChat();
  if (settings.visible) phone.show();
  else if (settings.idle === "decor") phone.hide();
  else phone.refreshLauncher(app.state ? totalUnread(app.state, app.chat()) : 0);
  receipts();
  window.__stphone = {
    destroy() {
      clearInterval(clockTimer);
      for (const off of offs) off();
      offCalls();
      offMusic();
      menuItem.remove();
      phone.destroy();
      document.querySelectorAll(".stphone-receipt-host").forEach((n) => n.remove());
    }
  };
  console.info("[stphone] 特蕾莎小手机已加载");
}
var start = () => {
  try {
    init();
  } catch (e) {
    console.error("[stphone] 初始化失败", e);
  }
};
var jq = globalThis.jQuery;
if (typeof jq === "function") jq(start);
else if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
else start();
