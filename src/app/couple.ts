/** 情侣空间（6.2c）：你手动开启、每日一问你的回答、一起做的事清单（PhoneApp 的方法，在 app.ts 里合并） */
import { type OpResult } from '../core/apply.ts';
import { newId } from '../core/archive.ts';
import { sameWish, type CoupleSpace } from '../core/couple.ts';
import type { Archive } from '../core/types.ts';
import type { PhoneApp } from '../app.ts';

const ok = (id: string): OpResult => ({ ok: true, eventId: id, duplicate: false });

/** 取出（没有就建）这个人的空间 */
function spaceOf(d: Archive, personId: string): CoupleSpace {
  d.couple ??= { spaces: {} };
  return (d.couple.spaces[personId] ??= { qa: [], wishes: [] });
}

export const coupleMethods = {
  setCoupleManual(this: PhoneApp, personId: string, on: boolean): Promise<OpResult> {
    return this.op(d => {
      if (!d.people[personId]) return { ok: false, reason: '人物不存在' };
      const sp = spaceOf(d, personId);
      if (on) sp.manual = true;
      else delete sp.manual;
      return ok(personId);
    });
  },

  /** 你对某天题目的回答（你的操作，不跟剧情回退）；空的就是撤回回答 */
  answerCouple(this: PhoneApp, personId: string, day: string, qid: string, text: string): Promise<OpResult> {
    return this.op(d => {
      if (!d.people[personId]) return { ok: false, reason: '人物不存在' };
      const sp = spaceOf(d, personId);
      const t = text.trim().slice(0, 500);
      let e = sp.qa.find(x => x.day === day);
      if (!e) sp.qa.push((e = { day, qid }));
      if (t) e.mine = t;
      else delete e.mine;
      sp.qa.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
      sp.qa = sp.qa.slice(-400);
      return ok(day);
    });
  },

  addCoupleWish(this: PhoneApp, personId: string, text: string): Promise<OpResult> {
    return this.op(d => {
      const t = text.trim().slice(0, 80);
      if (!t) return { ok: false, reason: '写一件想一起做的事' };
      const sp = spaceOf(d, personId);
      if (sameWish(sp.wishes, t)) return { ok: false, reason: '清单里已经有了' };
      const id = newId('cw');
      sp.wishes.push({ id, text: t, by: 'user' });
      return ok(id);
    });
  },

  /** 手动打勾 / 取消（at 是剧情时间） */
  toggleCoupleWish(this: PhoneApp, personId: string, wishId: string, at: number): Promise<OpResult> {
    return this.op(d => {
      const w = d.couple?.spaces[personId]?.wishes.find(x => x.id === wishId);
      if (!w) return { ok: false, reason: '这一条不在了' };
      if (w.done) delete w.done;
      else w.done = { at };
      return ok(wishId);
    });
  },

  removeCoupleWish(this: PhoneApp, personId: string, wishId: string): Promise<OpResult> {
    return this.opUndoable('删掉了一件想一起做的事', d => {
      const sp = d.couple?.spaces[personId];
      if (!sp || !sp.wishes.some(x => x.id === wishId)) return { ok: false, reason: '这一条不在了' };
      sp.wishes = sp.wishes.filter(x => x.id !== wishId);
      return ok(wishId);
    });
  },
};

export type CoupleMethods = typeof coupleMethods;
