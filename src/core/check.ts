/**
 * 检查存档：手机内容存了很多版，结构改过不少次。这里找出指向不存在的东西的记录、重复、乱序，
 * 能安全修的就修（只删“指向已经不存在的东西”的零碎记录，不动消息和剧情）。
 */
import type { ChatView } from './archive.ts';
import { archiveBytes, fmtBytes } from './compact.ts';
import { likelySame } from './merge.ts';
import { groupStates } from './social.ts';
import type { Archive } from './types.ts';

export interface CheckItem {
  /** ok：没问题；info：旧数据之类，不影响使用；fix：可以修 */
  level: 'ok' | 'info' | 'fix';
  text: string;
}

interface Found {
  items: CheckItem[];
  fix: ((a: Archive) => void)[];
}

function scan(a: Archive, chat: ChatView): Found {
  const items: CheckItem[] = [];
  const fix: ((a: Archive) => void)[] = [];
  const add = (level: CheckItem['level'], text: string, f?: (a: Archive) => void) => {
    items.push({ level, text });
    if (f) fix.push(f);
  };
  const ids = new Set<string>();
  let dup = 0;
  let maxSeq = 0;
  let outOfOrder = 0;
  let prev = -Infinity;
  for (const e of a.events) {
    if (ids.has(e.id)) dup++;
    ids.add(e.id);
    maxSeq = Math.max(maxSeq, e.seq);
    if (e.seq < prev) outOfOrder++;
    prev = e.seq;
  }
  if (dup)
    add('fix', `${dup} 条记录重复了`, d => {
      const seen = new Set<string>();
      d.events = d.events.filter(e => (seen.has(e.id) ? false : (seen.add(e.id), true)));
    });
  if (outOfOrder) add('fix', `${outOfOrder} 条记录顺序乱了`, d => void d.events.sort((x, y) => x.seq - y.seq));
  if (a.seq < maxSeq) add('fix', '记录编号落后了（新记录可能会和旧的撞号）', d => void (d.seq = Math.max(d.seq, ...d.events.map(e => e.seq))));

  const people = new Set(Object.keys(a.people));
  const groups = groupStates(a, chat);
  const missingConvs = Object.values(a.convs).filter(c => (c.kind === 'dm' ? !people.has(c.personId) : !groups.has(c.personId)));
  if (missingConvs.length)
    add('fix', `${missingConvs.length} 个会话的人或群已经不在了`, d => {
      for (const c of missingConvs) delete d.convs[c.id];
    });
  const missingContacts = Object.keys(a.contacts).filter(id => !people.has(id));
  if (missingContacts.length)
    add('fix', `${missingContacts.length} 个联系人对应的人物已经删了`, d => {
      for (const id of missingContacts) delete d.contacts[id];
    });
  const strayMemos = Object.keys(a.memos ?? {}).filter(id => !people.has(id));
  const strayStages = Object.keys(a.stages ?? {}).filter(id => !people.has(id.replace(/@mem$/, '')));
  const strayLater = (a.later ?? []).filter(x => (x.scope.personId && !people.has(x.scope.personId)) || (x.scope.groupId && !groups.has(x.scope.groupId)));
  const strayGames = (a.games ?? []).filter(g => !people.has(g.with));
  const stray = strayMemos.length + strayStages.length + strayLater.length + strayGames.length;
  if (stray)
    add('fix', `${stray} 条记忆、关系阶段、待回复、小游戏属于已经删掉的人`, d => {
      for (const id of strayMemos) delete d.memos![id];
      for (const id of strayStages) delete d.stages![id];
      d.later = (d.later ?? []).filter(x => !strayLater.includes(x));
      d.games = (d.games ?? []).filter(g => !strayGames.includes(g));
    });
  const deadRefs = a.deletedEvents.filter(id => !ids.has(id)).length + a.revokedEvents.filter(id => !ids.has(id)).length;
  if (deadRefs)
    add('fix', `${deadRefs} 条“已删除 / 已撤销”标记指向的记录已经不在了`, d => {
      d.deletedEvents = d.deletedEvents.filter(id => ids.has(id));
      d.revokedEvents = d.revokedEvents.filter(id => ids.has(id));
    });
  const deadOps = Object.entries(a.ops).filter(([, id]) => !ids.has(id) && id.startsWith('ev_')).length;
  if (deadOps > 50)
    add('fix', `${deadOps} 条防重复记录已经没用了（占地方）`, d => {
      for (const [k, id] of Object.entries(d.ops)) if (!ids.has(id) && id.startsWith('ev_')) delete d.ops[k];
    });
  const dt = a.dating;
  if (dt) {
    const prof = new Set(dt.profiles.map(p => p.id));
    const lost = dt.matches.filter(m => !prof.has(m.id));
    if (lost.length) add('fix', `心动里 ${lost.length} 个配对找不到对方的资料`, d => void (d.dating!.matches = d.dating!.matches.filter(m => prof.has(m.id))));
    const oldMeet = dt.matches.filter(m => m.meet && m.meet.t === undefined).length;
    if (oldMeet) add('info', `心动里 ${oldMeet} 个约定是旧版本记的，只有原话没有具体时间（下次约的会有）`);
  }
  for (const [x, y] of likelySame(a).slice(0, 5)) {
    const px = a.people[x]!, py = a.people[y]!;
    const stranger = !a.contacts[x] ? px : !a.contacts[y] ? py : null;
    add('info', `「${px.name}」和「${py.name}」可能是同一个人${stranger ? `：在消息里打开「${stranger.name}」的对话，点上方的“这是……”就能合并` : '（名字的简称对得上）'}`);
  }
  const noMemoLong = Object.keys(a.people).filter(id => !a.memos?.[id] && a.events.filter(e => e.actor === id && e.type === 'dm.send').length > 60).length;
  if (noMemoLong) add('info', `${noMemoLong} 个人聊了很多但还没有“TA 记得的事”（开着自动整理的话会慢慢补上）`);
  const size = archiveBytes(a);
  add(size > 3 * 1024 * 1024 ? 'info' : 'ok', `大小 ${fmtBytes(size)}，${a.events.length} 条记录${size > 3 * 1024 * 1024 ? '，有点大了，可以用“数据瘦身”压缩旧聊天' : ''}`);
  if (!items.some(i => i.level === 'fix')) items.unshift({ level: 'ok', text: '没发现要修的问题' });
  return { items, fix };
}

/** 问题报告用：还在“待确认”的记录（发给谁、什么事、为什么卡住），最近的在前 */
export function pendingRecords(a: Archive): { 时间: string; 类型: string; 谁: string; 内容: string; 原因: string }[] {
  const name = (id: unknown) => (id === 'user' ? '我' : a.people[String(id)]?.name ?? String(id ?? ''));
  return a.events
    .filter(e => e.status === 'needs_info')
    .slice(-50)
    .reverse()
    .map(e => ({
      时间: new Date(e.createdAt).toISOString(),
      类型: e.type,
      谁: e.actor === 'user' ? `我 → ${name(e.payload.to ?? e.payload.group)}` : name(e.actor),
      内容: String(e.payload.text ?? e.payload.name ?? e.payload.note ?? '').slice(0, 120),
      原因: e.reason ?? '',
    }));
}

export function checkArchive(a: Archive, chat: ChatView): CheckItem[] {
  return scan(a, chat).items;
}

/** 修好能修的；返回修了几项 */
export function repairArchive(a: Archive, chat: ChatView): number {
  const { fix } = scan(a, chat);
  for (const f of fix) f(a);
  return fix.length;
}
