/**
 * 群功能（任务 4.3）：群公告、群昵称、@ 选人、有人 @ 我、免打扰时的未读。
 * 纯逻辑，不引用别的模块（免得和 social / apply / context 互相引用）。
 */

/** 群公告最长多少字 */
export const MAX_NOTICE = 300;
/** 群昵称最长多少字 */
export const MAX_NICK = 16;

/**
 * 认出一条群消息是不是在发群公告：“群公告：……”“【群公告】……”“[群公告] ……”。
 * 前面可以带“@所有人 ”。是的话返回公告正文（去掉前缀），不是返回 null。
 */
export function noticeText(text: string): string | null {
  const t = String(text ?? '').trim().replace(/^[@＠](所有人|全体成员)\s*/, '');
  const m = /^(?:【群公告】|\[群公告\]|群公告\s*[:：])\s*([\s\S]+)$/.exec(t);
  if (!m) return null;
  const body = m[1]!.trim().slice(0, MAX_NOTICE);
  return body || null;
}

/** 群公告在聊天顶上那一条显示的短句（一行） */
export function noticeShort(text: string, max = 40): string {
  const one = String(text ?? '').replace(/\s+/g, ' ').trim();
  return one.length > max ? `${one.slice(0, max)}…` : one;
}

/** 整理群昵称：去掉前后空白和换行，最多 16 个字；空的返回空串（= 不设） */
export function cleanNick(s: string): string {
  return String(s ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, MAX_NICK);
}

/** 这句话有没有 @ 到我（@所有人、@我的群昵称 / 手机昵称 / 用户名） */
export function atMe(text: string, myNames: readonly string[]): boolean {
  const t = String(text ?? '');
  if (/[@＠](所有人|全体成员|all|everyone)/i.test(t)) return true;
  return myNames.some(n => !!n && (t.includes(`@${n}`) || t.includes(`＠${n}`)));
}

/**
 * 输入框里刚打了一个“@”：返回插入名字后的新内容和光标位置。
 * 光标前一个字是“@”时就接在它后面，否则补一个“@”。名字后面跟一个空格。
 */
export function insertMention(value: string, caret: number, name: string): { value: string; caret: number } {
  const at = Math.max(0, Math.min(caret, value.length));
  const before = value.slice(0, at);
  const after = value.slice(at);
  const typed = /[@＠]$/.test(before);
  const ins = `${typed ? '' : '@'}${name} `;
  const v = before + ins + after.replace(/^ /, '');
  return { value: v, caret: before.length + ins.length };
}

/**
 * 会话列表里的未读：开了免打扰的会话不算进总数（只显示一个小红点），
 * 除非有人 @ 了我（和微信一样，“[有人@我]”照样提醒）。
 */
export function countedUnread(unread: number, muted: boolean, mentioned: boolean): number {
  if (!unread) return 0;
  if (!muted) return unread;
  return mentioned ? 1 : 0;
}
