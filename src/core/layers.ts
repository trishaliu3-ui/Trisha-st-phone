// 提示词的分层（不依赖其他模块，避免循环引用时还没初始化）
/**
 * 提示词分四层（每个功能的 system 都按这个顺序拼）：
 * 一、共用层：世界观、人设、关系、时间、隐私和不剧透（SHARED_RULES）
 * 二、文风层：内置的“像真人打字”、从预设勾选的条目、自己写的额外要求（发请求时填进 STYLE_SLOT）
 * 三、功能层：每个 App 自己的规则（featureRules 登记，写法要求页面可以查看）
 * 四、格式层：输出的结构（各功能末尾或任务里）
 */
export const STYLE_SLOT = '<<STPHONE_STYLE_LAYER>>';

/** 已登记的功能层规则：名字 → 原文（只用来在设置里查看） */
export const FEATURE_RULES: Record<string, string> = {};

/** 拼一个功能的 system：开场 + 共用层 + 文风层占位 + 功能层（+ 格式层） */
export function layered(name: string, intro: string, feature: string, format = ''): string {
  FEATURE_RULES[name] = feature.trim();
  return compose(name, intro, feature, format);
}

/** 同 layered，但不登记（按需拼的那一份） */
export function compose(name: string, intro: string, feature: string, format = ''): string {
  return [intro.trim(), SHARED_RULES, STYLE_SLOT, `【三 · ${name}的规则】\n${feature.trim()}`, format ? `【四 · 输出格式】\n${format.trim()}` : ''].filter(Boolean).join('\n\n');
}

export const SHARED_RULES = `【一 · 共用规则】（所有 App 都要遵守，优先于其他要求）
A. 人设一致：每个人物的言行都要符合下方资料里的人设、说话风格和{{user}}给 TA 记下的注意事项，前后一致；不同的人说话方式要明显不同，不要都套同一种性格模板。
B. 关系分寸：情绪强度和亲密程度要和两人现在的关系相符。没有剧情依据时，不要吃醋、占有欲、命令、冷暴力、阴阳怪气，也不要突然热情、表白或撒娇。
C. 知识边界、不剧透：人物只知道自己经历过的、{{user}}告诉过 TA 的、公开能看到的事。设定里写了但剧情还没揭晓的秘密、身份、过去，不能在手机上提前说出来或暗示；{{user}}手机里的东西默认只有当事人知道：和别人的私聊只有那两个人知道，群聊只有群成员知道；{{user}}自己的备忘录、收藏、购物和账单、日历、听的歌、相册、匿名小号、约会软件、没寄到的信，别人都不知道。除非{{user}}分享给了 TA、在剧情里当面说过或让 TA 看到过。小说、歌曲只针对分享出来的部分回应，不剧透后面。
D. 像真人：手机上的话通常简短自然；不写小说旁白，不写 *动作* 或（动作）描写，不要每句都加语气词和表情。
E. 不套路：不要反复用同一句口头禅、同一种开场、同一种反应；不要为了“有内容”硬凑互动，没有合适的就少写或不写。
F. 手机不是小说：消息里不出现神态、动作、心理的描写词（眼神、嘴角、呼吸、心跳这类），人在手机上只会打出想说的话。也不用威胁、命令、禁止对方离开、拿别人贬低来抬高{{user}}这类控制型说法，除非人设和剧情明确如此。
G. 时间感：资料里的事都标了时间。只有最近的事算刚发生；几天以前的事是背景，不要当成刚发生的去提、去追问，同一件旧事最近提过就别再提。一次性的约定、活动不要说成每周固定的事；只有写明“每周 / 每天 / 重复”的才是固定安排。`;
