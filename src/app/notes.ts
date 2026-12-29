/** 拾光和便签：收藏、备忘录（PhoneApp 的方法，按功能拆出来；在 app.ts 里合并回去） */
import { type OpResult } from '../core/apply.ts';
import { newId } from '../core/archive.ts';
import type { Fav } from '../core/types.ts';
import type { PhoneApp } from '../app.ts';

export const notesMethods = {
  addFav(this: PhoneApp, f: Omit<Fav, 'id' | 'at'>): Promise<OpResult> {
    return this.op(d => {
      d.favs ??= [];
      if (f.ref && d.favs.some(x => x.kind === f.kind && x.ref === f.ref && x.desc === f.desc)) return { ok: false, reason: '已经收藏过了' };
      d.favs.unshift({ ...f, title: f.title.slice(0, 80), desc: f.desc.slice(0, 1500), id: newId('fv'), at: Date.now() });
      d.favs = d.favs.slice(0, 500);
      return { ok: true, eventId: 'fav', duplicate: false };
    });
  },

  removeFav(this: PhoneApp, id: string): Promise<OpResult> {
    return this.opUndoable('取消了收藏', d => {
      d.favs = (d.favs ?? []).filter(x => x.id !== id);
      return { ok: true, eventId: 'fav', duplicate: false };
    });
  },

  saveNote(this: PhoneApp, n: { id?: string; title: string; text: string; pinned?: boolean }): Promise<OpResult> {
    return this.op(d => {
      d.notes ??= [];
      const now = Date.now();
      const title = n.title.trim().slice(0, 60);
      const text = n.text.slice(0, 20000);
      if (!title && !text.trim()) return { ok: false, reason: '备忘录是空的' };
      const cur = n.id ? d.notes.find(x => x.id === n.id) : undefined;
      if (cur) Object.assign(cur, { title, text, updated: now, ...(n.pinned !== undefined ? { pinned: n.pinned } : {}) });
      else d.notes.unshift({ id: n.id ?? newId('nt'), title, text, ...(n.pinned ? { pinned: true } : {}), created: now, updated: now });
      return { ok: true, eventId: cur?.id ?? d.notes[0]!.id, duplicate: false };
    });
  },

  deleteNote(this: PhoneApp, id: string): Promise<OpResult> {
    return this.opUndoable('删除了备忘录', d => {
      d.notes = (d.notes ?? []).filter(x => x.id !== id);
      return { ok: true, eventId: 'note', duplicate: false };
    });
  },
};

export type NotesMethods = typeof notesMethods;
