/**
 * 群像真的群（4.2）：从存档里算一个群的样子和热度。
 * 单独放一个文件：group-life.ts 只放不依赖别的模块的纯逻辑，免得和 context / apply 循环引用时读到还没初始化的常量。
 */
import type { Archive, Person } from './types.ts';
import { isEventEffective, type ChatView } from './archive.ts';
import { groupStates } from './social.ts';
import { timeline } from './clock.ts';
import { groupHeat, groupVoices, type Heat, type Voice } from './group-life.ts';

/** 存档里一个群的样子和热度（提示词和把关共用） */
export function archiveGroupLife(a: Archive, chat: ChatView, gid: string): { voices: Map<string, Voice>; heat: Heat } | null {
  const g = groupStates(a, chat).get(gid);
  if (!g) return null;
  const msgs = a.events.filter(e => e.type === 'group.send' && e.payload.group === gid && isEventEffective(a, e, chat));
  const voices = groupVoices({
    groupId: gid,
    members: g.members.map(id => a.people[id]).filter((p): p is Person => !!p),
    recentSpeakers: msgs.slice(-30).map(e => e.actor).filter(x => x !== 'user'),
    ...(a.groupVoices?.[gid] ? { manual: a.groupVoices[gid] } : {}),
  });
  const tl = timeline(a, chat);
  const times = msgs.map(e => tl.at.get(e.id)).filter((t): t is number => t !== undefined);
  const heat: Heat = tl.now.source === 'real' || !times.length ? (msgs.length ? 'normal' : 'cold') : groupHeat(times, tl.now.minutes);
  return { voices, heat };
}

