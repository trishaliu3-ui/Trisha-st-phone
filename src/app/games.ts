/** 游园会：开局、出招、结束（PhoneApp 的方法，按功能拆出来；在 app.ts 里合并回去） */
import { type OpResult } from '../core/apply.ts';
import { newId } from '../core/archive.ts';
import * as host from '../host/st.ts';
import type { GameKind, GameSession } from '../core/types.ts';
import { buildGamePrompt, gameOf, newGame, userGameResult } from '../core/games.ts';
import type { PhoneApp } from '../app.ts';

export const gamesMethods = {
  startGame(this: PhoneApp, kind: GameKind, withId: string, state: Record<string, unknown>): Promise<OpResult> {
    return this.op(d => {
      if (!d.people[withId]) return { ok: false, reason: '人物不存在' };
      const g = newGame(d, kind, withId, state);
      return { ok: true, eventId: g.id, duplicate: false };
    });
  },

  gameUpdate(this: PhoneApp, id: string, fn: (g: GameSession) => void): Promise<OpResult> {
    return this.op(d => {
      const g = gameOf(d, id);
      if (!g) return { ok: false, reason: '对局不存在' };
      fn(g);
      return { ok: true, eventId: id, duplicate: false };
    });
  },

  deleteGame(this: PhoneApp, id: string): Promise<OpResult> {
    return this.opUndoable('删除了对局', d => {
      d.games = (d.games ?? []).filter(g => g.id !== id);
      return { ok: true, eventId: id, duplicate: false };
    });
  },

  /** 让人物在游戏里说话 / 出题；返回解析后的 JSON，失败返回中文原因 */
  async gameAsk(this: PhoneApp, id: string, task: string, format: string): Promise<Record<string, unknown> | string> {
    const g = this.state ? gameOf(this.state, id) : undefined;
    if (!g) return '对局不存在';
    const { user, char } = host.names();
    const prompt = buildGamePrompt(this.state!, host.chatView(), g, task, format, { user, char });
    const j = await this.askJson(prompt.system, prompt.user, 'live');
    return typeof j === 'string' ? j : j && typeof j === 'object' ? (j as Record<string, unknown>) : '没有得到可用的结果';
  },

  endGame(this: PhoneApp, id: string, result: string, highlight = ''): Promise<OpResult> {
    return this.op((d, c) => {
      const g = gameOf(d, id);
      if (!g) return { ok: false, reason: '对局不存在' };
      if (g.over) return { ok: true, eventId: id, duplicate: true };
      return userGameResult(d, c, newId('op'), g, result, highlight);
    });
  },
};

export type GamesMethods = typeof gamesMethods;
