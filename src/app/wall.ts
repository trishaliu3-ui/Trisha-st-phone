/** 表白墙、二手墙、失物招领（4.7）：投稿、到点统一发朋友圈（PhoneApp 的方法，在 app.ts 里合并回去） */
import { userAddContact, userCreatePerson, type OpResult } from '../core/apply.ts';
import { dueWall, publishWall, userWallSubmit } from '../core/wall-due.ts';
import type { WallIdea } from '../core/wall.ts';
import { newId } from '../core/archive.ts';
import * as host from '../host/st.ts';
import type { PhoneApp } from '../app.ts';

export const wallMethods = {
  /** 加一个墙（建账号并存进通讯录） */
  addWall(this: PhoneApp, idea: Pick<WallIdea, 'kind' | 'name' | 'summary'>): Promise<OpResult> {
    return this.op((d, c) => {
      const p = userCreatePerson(d, { name: idea.name, summary: idea.summary, wall: { kind: idea.kind } });
      if (typeof p === 'string') return { ok: false, reason: p };
      return userAddContact(d, c, newId('op'), p.id);
    });
  },

  /** 投稿默认匿名还是署名（存在墙上） */
  setWallSigned(this: PhoneApp, wallId: string, signed: boolean): Promise<OpResult> {
    return this.op(d => {
      const p = d.people[wallId];
      if (!p?.wall) return { ok: false, reason: '这不是墙的账号' };
      p.wall = { ...p.wall, ...(signed ? { signed: true } : {}) };
      if (!signed) delete p.wall.signed;
      return { ok: true, eventId: wallId, duplicate: false };
    });
  },

  /** 给墙投稿：墙马上自动回复，不调用模型 */
  submitWall(this: PhoneApp, wallId: string, text: string, opId: string): Promise<OpResult> {
    const p = this.state?.people[wallId];
    const anon = !p?.wall?.signed;
    const sign = this.state?.me?.nickname?.trim() || host.names().user;
    return this.op((d, c) => userWallSubmit(d, c, opId, wallId, text, anon, sign));
  },

  /** 到点了的投稿发到墙上；发了以后请朋友圈里的人来看看（跟着回复方式走） */
  async sweepWall(this: PhoneApp): Promise<number> {
    const s = this.state;
    if (!s || this.wallSweeping) return 0;
    if (!dueWall(s, host.chatView()).length) return 0;
    this.wallSweeping = true;
    try {
      let n = 0;
      await this.op((d, c) => {
        n = publishWall(d, c).length;
        return n ? { ok: true, eventId: 'wall', duplicate: false } : { ok: true, eventId: 'wall', duplicate: true };
      });
      if (n) this.scheduleReply({ moments: true });
      return n;
    } finally {
      this.wallSweeping = false;
    }
  },
};

export type WallMethods = typeof wallMethods;
