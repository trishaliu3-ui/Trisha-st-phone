/**
 * 合并人物（任务 1.2）：正文里用简称、外号多建出来的人（常是“陌生人”），用户指认“这是……”某个已有的人后，
 * 把他名下的消息、事件、记忆都并过去，删掉多出来的人。
 * 人物 ID 是随机串，整份存档里等于这个 ID 的字符串都换成目标 ID；以 ID 为键的记录（会话、联系人、记忆、关系阶段）
 * 目标已经有的保留目标的。并过去以后同一句话出现两遍的，后来那条作废（不删，可以在生成记录里看到）。
 */
import { isEventEffective, type ChatView } from './archive.ts';
import { dmConvId, type OpResult } from './apply.ts';
import type { Archive } from './types.ts';
import { autoAliases, normName, normText } from './who.ts';

/** 把对象里所有等于 from 的字符串换成 to；键名等于 from 的，目标键不存在才搬过去 */
function swapIds(node: unknown, map: Map<string, string>): unknown {
  if (typeof node === 'string') return map.get(node) ?? node;
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i++) node[i] = swapIds(node[i], map);
    return node;
  }
  if (node && typeof node === 'object') {
    const o = node as Record<string, unknown>;
    for (const k of Object.keys(o)) {
      const v = swapIds(o[k], map);
      const nk = map.get(k);
      if (nk !== undefined) {
        if (!(nk in o)) o[nk] = v;
        delete o[k];
      } else o[k] = v;
    }
    return o;
  }
  return node;
}

export function userMergePerson(a: Archive, chat: ChatView, opId: string, fromId: string, intoId: string): OpResult {
  if (a.ops[opId]) return { ok: true, eventId: a.ops[opId]!, duplicate: true };
  const from = a.people[fromId];
  const into = a.people[intoId];
  if (!from || !into) return { ok: false, reason: '人物不存在' };
  if (fromId === intoId) return { ok: false, reason: '是同一个人' };

  // 目标原来就有的消息（用来去掉并过来后重复的那句）
  const said = new Set(
    a.events
      .filter(e => e.type === 'dm.send' && e.actor === intoId && isEventEffective(a, e, chat))
      .map(e => normText(String(e.payload.text ?? ''))),
  );
  const moved = a.events.filter(e => e.actor === fromId).map(e => e.id);

  // 整份存档里换 ID（防重复记录 ops 的键是操作号，不动）；以 ID 为键的，目标已经有就保留目标的
  delete a.people[fromId];
  const map = new Map([
    [fromId, intoId],
    [dmConvId(fromId), dmConvId(intoId)],
  ]);
  const top = a as unknown as Record<string, unknown>;
  for (const k of Object.keys(top)) if (k !== 'ops') top[k] = swapIds(top[k], map);
  // 会话对象里的 id 字段也跟着键名改
  const conv = a.convs[dmConvId(intoId)];
  if (conv) conv.id = dmConvId(intoId);

  // 记住这个叫法，下次正文再这么写直接认出来
  const forms = new Set([into.name, ...into.aliases, ...autoAliases(into.name)].map(normName));
  const extra = [from.name, ...from.aliases].filter(n => n && !forms.has(normName(n)) && !/^号码\s/.test(n));
  into.aliases = [...new Set([...into.aliases, ...extra])].slice(0, 10);

  // 同一句话并过来以后出现两遍：留原来的
  const movedSet = new Set(moved);
  for (const e of a.events) {
    if (!movedSet.has(e.id) || e.type !== 'dm.send' || !isEventEffective(a, e, chat)) continue;
    const t = normText(String(e.payload.text ?? ''));
    if (!t) continue;
    if (said.has(t)) a.revokedEvents.push(e.id);
    else said.add(t);
  }
  // 目标在通讯录里：并过来的消息不再算陌生人
  if (a.contacts[intoId]) for (const e of a.events) if (movedSet.has(e.id) && e.payload.stranger) delete e.payload.stranger;

  a.ops[opId] = `merge_${fromId}`;
  return { ok: true, eventId: `merge_${fromId}`, duplicate: false };
}

/** 存档检查用：名字像是同一个人的几对（简称对全名），只提示，不自动合并 */
export function likelySame(a: Archive): [string, string][] {
  const ps = Object.values(a.people).filter(p => !p.status);
  const out: [string, string][] = [];
  for (const p of ps)
    for (const q of ps) {
      if (p.id >= q.id) continue;
      const pf = [p.name, ...p.aliases].map(normName);
      const qf = [q.name, ...q.aliases].map(normName);
      const ps2 = [p.name, ...p.aliases].flatMap(autoAliases).map(normName);
      const qs2 = [q.name, ...q.aliases].flatMap(autoAliases).map(normName);
      if (pf.some(x => qf.includes(x) || qs2.includes(x)) || qf.some(x => ps2.includes(x))) out.push([p.id, q.id]);
    }
  return out;
}
