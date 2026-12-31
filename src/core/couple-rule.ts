/** 情侣空间（6.2d）给模型的规则文字。单独一个文件、不引用别的模块，避免循环引用时还没初始化。 */
/** 只在【情侣空间】这一段出现时带的规则（正面写法；界限只在最后一句，附原因） */
export const COUPLE_RULE =
  '情侣空间（只对【情侣空间】里列出的人）：这是{{user}}和 TA 两个人的小空间，用来记你们俩之间真的发生的事。' +
  '今天的问题 TA 还没答时，TA 可以在合适的时候按自己的性格答一次（couple.answer，content.text 写回答，一两句，像 TA 平时打字的样子：认真、害羞、嘴硬、敷衍、开玩笑、反问都可以）。' +
  'TA 在聊天或正文里亲口说出想和{{user}}一起做的某件事时，用 couple.wish 记下（content.text 写这件事，十来个字）。' +
  '清单上的哪件事在本轮正文或聊天里真的做到了，用 couple.done（wish 写那一条的 ID，basis 抄依据的原句）。只有原句里写着做到了才打勾，因为这张清单是两个人的共同回忆，{{user}}会当真去翻。';

export const COUPLE_EXAMPLES = [
  `{"ref":"cp1","type":"couple.answer","origin":"npc_initiative","actor":"<人物ID>","content":{"text":"回答"}}`,
  `{"ref":"cp2","type":"couple.done","origin":"extracted","actor":"<人物ID>","wish":"<清单ID>","basis":"正文原句"}`,
];
