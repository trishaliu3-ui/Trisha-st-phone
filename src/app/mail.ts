/** 信笺：写信、收外部邮件、日常邮件、已读（PhoneApp 的方法，按功能拆出来；在 app.ts 里合并回去） */
import { addBaseMails } from '../core/mail-base.ts';
import { type OpResult } from '../core/apply.ts';
import { newId } from '../core/archive.ts';
import * as host from '../host/st.ts';
import { mailState, userSendMail, type Mail } from '../core/mail.ts';
import { buildMailPrompt } from '../core/mail-prompt.ts';
import type { PhoneApp } from '../app.ts';

export const mailMethods = {
  mails(this: PhoneApp) {
    return mailState(this.state!, host.chatView());
  },

  sendMail(this: PhoneApp, input: Parameters<typeof userSendMail>[3]): Promise<OpResult> {
    return this.op((d, c) => userSendMail(d, c, newId('op'), input));
  },

  /** 收邮件：学校、公司、平台、国外的人这些外部来信（0~3 封，可能没有） */
  async fetchMail(this: PhoneApp): Promise<void> {
    if (!this.coord || this.mailBusy) return;
    this.mailBusy = true;
    this.setStatus({ kind: 'busy', text: '正在收取邮件…' });
    const res = await this.submitMail({ mode: 'inbox' }, 'mail:inbox');
    this.mailBusy = false;
    if (res.status === 'empty') return this.setStatus({ kind: 'info', text: '没有新邮件' });
    this.report(res, '收邮件');
  },

  submitMail(this: PhoneApp, extra: { mode: 'inbox' | 'reply'; mail?: Mail }, key: string) {
    const { user, char } = host.names();
    const chat: any[] = host.ctx().chat ?? [];
    const input = { charName: char, userName: user, lore: host.loreExcerpt(), persona: host.personaText(), recentStory: host.recentStory(chat.length), ...extra };
    return this.coord!.submit({
      input: { mode: 'phone_reply', charName: char, userName: user, lore: '', recentStory: [] },
      source: { kind: extra.mode === 'reply' ? 'phone_reply' : 'refresh', requestId: newId('rq'), anchor: host.opsAnchor() },
      prompt: (a, c) => buildMailPrompt(a, c, input),
      key,
      feature: 'live',
    });
  },

  /** 写给外部的邮件送到后：对方（机构或个人）可能回信 */
  async extMailReply(this: PhoneApp, m: Mail): Promise<void> {
    if (!this.coord) return;
    const res = await this.submitMail({ mode: 'reply', mail: m }, `mail:reply:${m.id}`);
    if (res.status === 'empty') return;
    this.report(res, '回信');
  },

  markMailRead(this: PhoneApp, id: string): void {
    if (this.state?.mailRead?.includes(id)) return;
    void this.op(d => {
      d.mailRead = [...(d.mailRead ?? []), id].slice(-500);
      return { ok: true, eventId: 'mail', duplicate: false };
    });
  },

  /** 收几封日常邮件（模板，不调用模型） */
  addBaseMails(this: PhoneApp, n = 3): Promise<OpResult> {
    return this.op((d, c) => {
      const k = addBaseMails(d, c, n);
      return k ? { ok: true, eventId: 'mail', duplicate: false } : { ok: false, reason: '没有新的了' };
    });
  },

  /** 全部标成已读 */
  markAllMailRead(this: PhoneApp, ids: string[]): Promise<OpResult> {
    return this.op(d => {
      d.mailRead = [...new Set([...(d.mailRead ?? []), ...ids])].slice(-1000);
      return { ok: true, eventId: 'mail', duplicate: false };
    });
  },
};

export type MailMethods = typeof mailMethods;
