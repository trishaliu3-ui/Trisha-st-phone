/** 心动：资料、刷卡片、配对、聊天（PhoneApp 的方法，按功能拆出来；在 app.ts 里合并回去） */
import { type OpResult } from '../core/apply.ts';
import * as host from '../host/st.ts';
import { cleanSpoken } from '../core/calls.ts';
import { buildDatingChatPrompt, buildProfilesPrompt, cleanProfiles, datingOf, pickCandidate, swipe, toMeet, type DatingState } from '../core/dating.ts';
import { logGen } from '../core/genlog.ts';
import { newId } from '../core/archive.ts';
import { userAddContact, userCreatePerson } from '../core/apply.ts';
import type { Person } from '../core/types.ts';
import { parts, storyNow } from '../core/clock.ts';
import type { PhoneApp } from '../app.ts';

export const datingMethods = {
  datingSet(this: PhoneApp, fn: (d: DatingState) => void): Promise<OpResult> {
    return this.op(d => {
      fn(datingOf(d));
      return { ok: true, eventId: 'dating', duplicate: false };
    });
  },

  /** 刷新附近的人：一次 6~8 个 */
  async datingGenerate(this: PhoneApp): Promise<string | null> {
    if (!this.state || this.datingBusy.has('gen')) return null;
    if (!this.state.dating?.me) return '先建一个匿名资料';
    this.datingBusy.add('gen');
    this.emit();
    // 剧情里的人要不要出现、考虑谁：程序决定（大部分刷新都不考虑）
    const cand = pickCandidate(this.state);
    const story = cand ? host.recentStory(Number.MAX_SAFE_INTEGER, 4, 300).map(m => `${m.speaker}：${m.text}`).join('\n') : '';
    const p = buildProfilesPrompt(this.state, host.chatView(), host.names(), host.loreExcerpt(1200), cand, story);
    const j = await this.askJson(p.system, p.user, 'live');
    this.datingBusy.delete('gen');
    if (typeof j === 'string') {
      this.emit();
      return j;
    }
    let n = 0;
    const cj = cand && j && typeof j === 'object' ? (j as { candidate?: { fits?: unknown; why?: unknown } }).candidate : undefined;
    if (cand) {
      const name = this.state?.people[cand]?.name ?? '';
      const fits = cj?.fits === true;
      logGen({ feature: 'live', at: Date.now(), ms: 0, system: '', user: '', raw: '', status: `心动考虑了让${name}出现：${fits ? '出现了' : '没出现'}（${String(cj?.why ?? '没说理由').slice(0, 60)}）` });
    }
    await this.datingSet(d => {
      if (cand) d.lastCandidate = { pid: cand, fits: cj?.fits === true, why: String(cj?.why ?? '').slice(0, 80), at: Date.now() };
      const list = cleanProfiles(this.state!, j, Date.now(), cj?.fits === false ? undefined : (cand ?? undefined));
      n = list.length;
      d.profiles.push(...list);
      // 只留最近的 120 个（配对过的留着）
      const keep = new Set(d.matches.map(m => m.id));
      d.profiles = d.profiles.filter((x, i, all) => keep.has(x.id) || i >= all.length - 120);
    });
    return n ? null : '这次没刷到合适的人，再试一次';
  },

  async datingSwipe(this: PhoneApp, id: string, kind: 'pass' | 'like' | 'super'): Promise<boolean> {
    let matched = false;
    await this.datingSet(d => (matched = swipe(d, id, kind)));
    // 先喜欢你、或者兴趣比较高的人，配对后可能先打招呼
    const p = this.state?.dating?.profiles.find(x => x.id === id);
    if (!this.settings.airplane && matched && p && (p.likedMe || p.interest > 0.55) && Math.random() < 0.6) setTimeout(() => void this.datingReply(id), 4000 + Math.random() * 6000);
    return matched;
  },

  async datingSend(this: PhoneApp, id: string, text: string): Promise<OpResult> {
    const t = text.trim().slice(0, 500);
    if (!t) return { ok: false, reason: '说点什么吧' };
    const st = this.state ? storyNow(this.state, host.chatView()).minutes : undefined;
    const r = await this.datingSet(d => {
      const m = d.matches.find(x => x.id === id);
      if (m && !m.ended) {
        m.msgs.push({ who: 'me', text: t, at: Date.now(), ...(st !== undefined ? { st } : {}) });
        m.read = m.msgs.length;
      }
    });
    clearTimeout(this.datingTimers.get(id));
    if (this.settings.airplane) return r;
    this.datingTimers.set(id, setTimeout(() => void this.datingReply(id), Math.max(2, this.settings.replyDelay || 6) * 1000));
    return r;
  },

  async datingReply(this: PhoneApp, id: string): Promise<void> {
    if (!this.state || this.datingBusy.has(id)) return;
    const prompt = buildDatingChatPrompt(this.state, host.chatView(), id, host.names());
    const m = this.state.dating?.matches.find(x => x.id === id);
    if (!prompt || !m || m.ended) return;
    this.datingBusy.add(id);
    this.emit();
    const j = await this.askJson(prompt.system, prompt.user, 'live');
    this.datingBusy.delete(id);
    if (typeof j === 'string' || !j) return this.emit();
    const msgs = (Array.isArray(j.msgs) ? j.msgs : j.msg ? [j.msg] : []).map((x: unknown) => cleanSpoken(String(x ?? ''))).filter(Boolean).slice(0, 3);
    const st = this.state ? storyNow(this.state, host.chatView()).minutes : Date.now() / 60000;
    let newMeet = false;
    await this.datingSet(d => {
      const mm = d.matches.find(x => x.id === id);
      if (!mm || mm.ended) return;
      for (const t of msgs) mm.msgs.push({ who: 'them', text: t, at: Date.now(), st });
      // 约定：在约的这一刻把“明天晚上七点”换成具体哪天几点，之后剧情往前走也不会错
      const meet = j.meet && typeof j.meet === 'object' ? toMeet(j.meet, st) : null;
      if (meet) {
        newMeet = !mm.meet || mm.meet.t !== meet.t || mm.meet.where !== meet.where;
        mm.meet = meet;
      }
      if (j.unmatch === true) mm.ended = 'them';
    });
    // 约好的见面记进你的日历（只有你自己看得到）
    const mm = this.state?.dating?.matches.find(x => x.id === id);
    const prof = this.state?.dating?.profiles.find(x => x.id === id);
    if (newMeet && mm?.meet?.t !== undefined && prof) {
      const pt = parts(mm.meet.t);
      const pad = (n: number) => String(n).padStart(2, '0');
      await this.addCalendar({ title: `和「${prof.nick}」见面`, date: `${pt.y}-${pad(pt.m)}-${pad(pt.d)}`, time: `${pad(pt.hh)}:${pad(pt.mm)}`, place: mm.meet.where, note: '心动上约的（只有你知道）', kind: 'date' });
    }
  },

  /**
   * 交换微信：从心动变成消息里的联系人。
   * - 背后是剧情里认识的人：一加就发现是 TA（“原来是你”），以后正文和手机都知道。
   * - 背后是剧情里还不认识的人：加上 TA，从此算认识了。
   * - 普通网友：新建一个人物放进通讯录。
   */
  async datingToContact(this: PhoneApp, id: string): Promise<{ ok: boolean; reason?: string; reveal?: string }> {
    const d = this.state?.dating;
    const m = d?.matches.find(x => x.id === id);
    const p = d?.profiles.find(x => x.id === id);
    if (!m || !p || m.ended) return { ok: false, reason: '这个配对不在了' };
    if (m.contact) return { ok: false, reason: '已经加过了' };
    let pid = p.person;
    const wasContact = !!(pid && this.state?.contacts[pid]);
    const r = await this.op((dd, c) => {
      if (!pid) {
        const np = userCreatePerson(dd, { name: p.nick, summary: `在心动（约会软件）上认识的网友，${p.age} 岁。${p.bio}`.slice(0, 200), speechStyle: p.voice }) as Person;
        pid = np.id;
      }
      if (!dd.contacts[pid]) userAddContact(dd, c, newId('op'), pid);
      const mm = dd.dating?.matches.find(x => x.id === id);
      if (mm) {
        mm.contact = pid;
        if (p.person) mm.revealed = true;
        mm.msgs.push({ who: 'me', text: '［交换了微信］', at: Date.now(), st: storyNow(dd, c.chat).minutes });
      }
      return { ok: true, eventId: pid, duplicate: false };
    });
    if (!r.ok) return { ok: false, reason: r.reason };
    return { ok: true, ...(p.person && wasContact ? { reveal: this.state?.people[p.person]?.name ?? '' } : {}) };
  },
};

export type DatingMethods = typeof datingMethods;
