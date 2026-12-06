/**
 * 所有 App 共用的“像真人、不 OOC、不剧透、不套路”规则，以及生成结果的程序检查。
 * 规则写进每个 App 的提示词；检查在提议生效前做，不额外调用模型。
 */
import { isEventEffective, type ChatView } from './archive.ts';
import type { Archive, Person } from './types.ts';

/** 写进每个 App 提示词的共用规则 */
export const SHARED_RULES = `共用规则（所有 App 都要遵守，优先于其他要求）：
A. 人设一致：每个人物的言行都要符合下方资料里的人设、说话风格和{{user}}给 TA 记下的注意事项，前后一致；不同的人说话方式要明显不同，不要都套同一种性格模板。
B. 关系分寸：情绪强度和亲密程度要和两人现在的关系相符。没有剧情依据时，不要吃醋、占有欲、命令、冷暴力、阴阳怪气，也不要突然热情、表白或撒娇。
C. 知识边界、不剧透：人物只知道自己经历过的、{{user}}告诉过 TA 的、公开能看到的事。设定里写了但剧情还没揭晓的秘密、身份、过去，不能在手机上提前说出来或暗示；{{user}}手机里的东西默认只有当事人知道：和别人的私聊只有那两个人知道，群聊只有群成员知道；{{user}}自己的备忘录、收藏、购物和账单、日历、听的歌、相册、匿名小号、约会软件、没寄到的信，别人都不知道。除非{{user}}分享给了 TA、在剧情里当面说过或让 TA 看到过。小说、歌曲只针对分享出来的部分回应，不剧透后面。
D. 像真人：手机上的话通常简短自然；不写小说旁白，不写 *动作* 或（动作）描写，不要每句都加语气词和表情。
E. 不套路：不要反复用同一句口头禅、同一种开场、同一种反应；不要为了“有内容”硬凑互动，没有合适的就少写或不写。`;

/** 人物资料行末尾附加：{{user}} 记下的注意事项 */
export function personNotes(p: Person): string {
  return p.donts?.length ? `｜{{user}} 记下的注意事项：${p.donts.join('；')}` : '';
}

const ACTION = /(^|[\s。，！？!?])\*[^*\n]{1,40}\*|[（(](?:笑|叹气|摸|揉|轻声|低声|看着|抱|撇嘴|挑眉|歪头|点头|摇头|脸红|沉默)[^）)\n]{0,20}[）)]/;
const EMOJI = /\p{Extended_Pictographic}/gu;

function grams(s: string): Set<string> {
  const t = s.replace(/[\s\p{P}\p{S}]/gu, '');
  const out = new Set<string>();
  for (let i = 0; i < t.length - 1; i++) out.add(t.slice(i, i + 2));
  return out;
}

/** 两句话的相似度（字符二元组的 Jaccard） */
export function similarity(a: string, b: string): number {
  const x = grams(a);
  const y = grams(b);
  if (x.size < 3 || y.size < 3) return a.trim() === b.trim() && a.trim().length > 4 ? 1 : 0;
  let n = 0;
  for (const g of x) if (y.has(g)) n++;
  return n / (x.size + y.size - n);
}

/** 这个人最近在手机上说过的话 */
export function recentTexts(a: Archive, chat: ChatView, actor: string, limit = 30): string[] {
  const out: string[] = [];
  for (let i = a.events.length - 1; i >= 0 && out.length < limit; i--) {
    const e = a.events[i]!;
    if (e.actor !== actor || !isEventEffective(a, e, chat)) continue;
    const t = e.payload.text;
    if (typeof t === 'string' && t.trim()) out.push(t);
  }
  return out;
}

/**
 * 检查人物要发的一段文字：动作描写、太长、表情太多、和自己最近说过的话几乎一样。
 * 返回拒绝原因；没问题返回 null。kind 决定长度上限（聊天短、帖子和信件长）。
 */
export function styleProblem(text: string, recent: string[], kind: 'chat' | 'post' | 'letter' = 'chat'): string | null {
  const t = text.trim();
  if (!t) return null;
  if (ACTION.test(t)) return '有动作描写（手机消息不写 *动作*）';
  const max = kind === 'chat' ? 160 : kind === 'post' ? 500 : 3000;
  if (t.length > max) return `太长了（${t.length} 字）`;
  const emoji = t.match(EMOJI)?.length ?? 0;
  if (kind !== 'letter' && emoji > 3 && emoji / Math.max(1, t.length) > 0.12) return '表情太多';
  if (t.length >= 6 && recent.some(r => similarity(r, t) >= 0.8)) return '和这个人最近说过的话几乎一样（重复）';
  return null;
}
