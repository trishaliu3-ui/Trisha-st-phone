/**
 * 6.2c 情侣空间的界面（设计见 docs/情侣空间设计.md）。
 * 入口在人物资料页（coupleBlock）；页面里三块：在一起第几天 + 纪念日、每日一问、想一起做的事。
 * 设置里的“情侣空间”关着时什么都不显示。
 */
import { calendarItems } from '../core/calendar.ts';
import { dateStr, parts, storyNow } from '../core/clock.ts';
import { coupleWords, dayCount, qaView, questionFor, sortWishes, togetherSince, type SpaceState } from '../core/couple.ts';
import { coupleSpaceOf, coupleStateIn } from '../core/couple-story.ts';
import { countdownOf, sortCountdowns } from '../core/home-widgets.ts';
import { displayName } from '../core/views.ts';
import type { Archive } from '../core/types.ts';
import type { ChatView } from '../core/archive.ts';
import { appWorld } from './apps.ts';
import { ask } from './confirm.ts';
import { h, icon } from './dom.ts';
import type { Phone, View } from './phone.ts';

/** 这个人的空间现在怎么显示 */
export function coupleStateOf(phone: Phone, s: Readonly<Archive>, personId: string): SpaceState {
  return coupleStateIn(s as Archive, personId, phone.settings.couple === true);
}

/** 资料页里的一块：入口，或者“开启我们的空间”。总开关关着时是 null */
export function coupleBlock(phone: Phone, personId: string, rerender: () => void): HTMLElement | null {
  const app = phone.app;
  const s = app.state;
  if (!s || phone.settings.couple !== true || !s.contacts[personId] || s.people[personId]?.status) return null;
  const st = coupleStateOf(phone, s, personId);
  const w = coupleWords(appWorld());
  if (st === 'hidden')
    return h(
      'div',
      { class: 'sp-cells sp-grouped sp-mt' },
      h(
        'button',
        {
          class: 'sp-cell sp-cell-row sp-couple-open',
          onclick: async () => {
            if (!(await ask(`开启和 ${displayName(s, personId)} 的${w.space}？\n关系还没写成恋人时也能手动开。只有你看得到，可以随时关掉。`, { ok: '开启' }))) return;
            await app.setCoupleManual(personId, true);
            rerender();
          },
        },
        h('span', { class: 'sp-cell-text sp-accent' }, `开启${w.space}`),
      ),
    );
  return h(
    'div',
    { class: 'sp-cells sp-grouped sp-mt' },
    h(
      'button',
      { class: 'sp-cell sp-cell-row sp-couple-entry', onclick: () => phone.creating.push(coupleView(personId)) },
      icon('heart', 18),
      h('span', { class: 'sp-cell-text' }, w.space),
      st === 'ended' ? h('span', { class: 'sp-cell-val' }, w.ended) : null,
      h('span', { class: 'sp-chev' }, icon('chevron', 15)),
    ),
  );
}

function todayKey(s: Readonly<Archive>, chat: ChatView): { key: string; minutes: number } {
  const now = storyNow(s as Archive, chat).minutes;
  return { key: dateStr(parts(now)), minutes: now };
}

export function coupleView(personId: string) {
  return (phone: Phone): View => {
    const pane = phone.creating;
    const app = phone.app;
    const w = coupleWords(appWorld());
    const body = h('div', { class: 'sp-app-body sp-couple' });
    const el = h('div', { class: 'sp-app-screen' }, h('header', { class: 'sp-nav sp-nav-plain' }, phone.backButton(pane), h('div', { class: 'sp-nav-title' }, w.space), h('div', { class: 'sp-nav-right' })), body);
    const render = () => {
      const s = app.state;
      if (!s || !s.people[personId]) return body.replaceChildren(h('div', { class: 'sp-empty' }, '人物不存在'));
      const chat = app.chat();
      const st = coupleStateOf(phone, s, personId);
      const readOnly = st !== 'open';
      // 你存的那份 + 这条剧情线上 TA 的回答、TA 提的愿望、剧情里做到了的（6.2d）
      const sp = coupleSpaceOf(s as Archive, chat, personId);
      const name = displayName(s, personId);
      const today = todayKey(s, chat);
      const items = calendarItems(s as Archive, chat);

      // 1. 在一起第几天 + 纪念日
      const since = togetherSince(items, personId);
      const n = since ? dayCount(since.date, today.minutes) : null;
      const cds = sortCountdowns(
        [
          ...items.filter(i => i.kind === 'anniversary' && (i.people ?? []).includes(personId)).map(i => countdownOf(i.id, i.title, 'anniversary', i.start ?? i.date, today.minutes)),
          s.people[personId]?.birthday ? countdownOf(`bd-${personId}`, `${name}的生日`, 'birthday', s.people[personId]!.birthday!, today.minutes) : null,
        ].filter((x): x is NonNullable<typeof x> => !!x),
      ).slice(0, 4);
      const head = h(
        'div',
        { class: 'sp-couple-head' },
        h('div', { class: 'sp-couple-names' }, `你 & ${name}`),
        h('div', { class: n ? 'sp-couple-days' : 'sp-couple-days sp-couple-days-none' }, n ? w.days(n) : w.noDays),
        readOnly ? h('div', { class: 'sp-couple-ended' }, w.ended) : null,
        !n && !readOnly ? h('p', { class: 'sp-hint' }, `在日程里记一个和 ${name} 有关、标题带“在一起”的纪念日，这里就会开始数。`) : null,
        cds.length ? h('ul', { class: 'sp-list sp-rounded sp-couple-cds' }, cds.map(c => h('li', null, h('div', { class: 'sp-row sp-row-compact' }, h('div', { class: 'sp-row-main' }, c.title), h('span', { class: 'sp-cell-val' }, c.inDays === 0 ? '就是今天' : `还有 ${c.inDays} 天`))))) : null,
      );

      // 2. 每日一问
      const q = questionFor(today.key, personId, sp.qa, appWorld());
      const entry = sp.qa.find(x => x.day === today.key);
      const v = qaView(entry);
      const input = h('textarea', { class: 'sp-field', rows: 2, maxlength: 500, placeholder: '写下你的回答（TA 答了之后你们才互相看得到）' }) as HTMLTextAreaElement;
      const qaBox = h(
        'div',
        { class: 'sp-couple-qa' },
        h('div', { class: 'sp-section-title sp-pad' }, w.question),
        h('div', { class: 'sp-couple-q sp-pad' }, q.text),
        v.state === 'both'
          ? h('div', { class: 'sp-pad' }, h('div', { class: 'sp-couple-ans' }, h('b', null, '你：'), v.mine), h('div', { class: 'sp-couple-ans' }, h('b', null, `${name}：`), v.theirs))
          : v.state === 'waitingTheirs'
            ? h('div', { class: 'sp-pad' }, h('div', { class: 'sp-couple-ans' }, h('b', null, '你：'), v.mine), h('p', { class: 'sp-hint' }, `${name} 还没答，答了就能看到。`))
            : readOnly
              ? h('p', { class: 'sp-hint sp-pad' }, '这里只能看了。')
              : h(
                  'div',
                  { class: 'sp-pad' },
                  v.state === 'waitingMine' && v.theirsHidden ? h('p', { class: 'sp-hint' }, `${name} 已经答了，你答完就能看到。`) : null,
                  input,
                  h(
                    'button',
                    {
                      class: 'sp-btn-primary sp-couple-send',
                      onclick: async () => {
                        if (!input.value.trim()) return phone.toast('先写下你的回答');
                        const r = await app.answerCouple(personId, today.key, q.id, input.value);
                        phone.toast(r.ok ? '答好了' : r.reason);
                        render();
                      },
                    },
                    '回答',
                  ),
                ),
      );

      // 3. 想一起做的事
      const wishIn = h('input', { class: 'sp-field sp-couple-wish-in', maxlength: 80, placeholder: '比如：一起去看海' }) as HTMLInputElement;
      const wishes = sortWishes(sp.wishes);
      const wishBox = h(
        'div',
        null,
        h('div', { class: 'sp-section-title sp-pad' }, w.wishes),
        wishes.length
          ? h(
              'ul',
              { class: 'sp-list sp-rounded sp-couple-wishes' },
              wishes.map(x =>
                h(
                  'li',
                  { class: x.done ? 'sp-couple-done' : '' },
                  h(
                    'div',
                    { class: 'sp-row sp-row-compact' },
                    h('button', { class: 'sp-couple-check', 'aria-label': x.done ? '取消打勾' : '打勾', disabled: readOnly, onclick: async () => (await app.toggleCoupleWish(personId, x.id, today.minutes), render()) }, x.done ? '✓' : ''),
                    h('div', { class: 'sp-row-main' }, x.text, x.by !== 'user' ? h('span', { class: 'sp-couple-by' }, ` · ${name}提的`) : null, x.done?.quote ? h('div', { class: 'sp-couple-quote' }, `“${x.done.quote}”`) : null),
                    readOnly ? null : h('button', { class: 'sp-mini-btn sp-couple-del', 'aria-label': '删掉', onclick: async () => (await app.removeCoupleWish(personId, x.id), render()) }, '删'),
                  ),
                ),
              ),
            )
          : h('p', { class: 'sp-hint sp-pad' }, '还没有。写下想和 TA 一起做的事，做到了就打个勾。'),
        readOnly
          ? null
          : h(
              'div',
              { class: 'sp-api-row sp-pad' },
              wishIn,
              h(
                'button',
                {
                  class: 'sp-mini-btn sp-couple-add',
                  onclick: async () => {
                    const r = await app.addCoupleWish(personId, wishIn.value);
                    if (!r.ok) return phone.toast(r.reason);
                    render();
                  },
                },
                '加上',
              ),
            ),
      );

      const foot = h(
        'div',
        { class: 'sp-pad sp-mt' },
        h('p', { class: 'sp-hint' }, `只有你看得到这里。每段关系一个空间，互不相通。${sp.manual ? '' : '关系阶段读到“恋人”一类时自动出现。'}`),
        sp.manual
          ? h(
              'button',
              {
                class: 'sp-mini-btn',
                onclick: async () => {
                  if (!(await ask('不再手动开着这个空间？\n里面写过的东西都留着；关系阶段是恋人时还会出现。', { ok: '关掉' }))) return;
                  await app.setCoupleManual(personId, false);
                  render();
                },
              },
              '不再手动开启',
            )
          : null,
      );
      body.replaceChildren(head, qaBox, wishBox, foot);
    };
    render();
    return { el, personId };
  };
}
