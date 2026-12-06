/**
 * 日历、天气，以及手动设置剧情时间的弹窗。
 */
import { calendarItems, itemsOn, lunarOf, upcoming, USER_KINDS, type CalItem, type CalKind, type CalRepeat } from '../core/calendar.ts';
import { dateStr, dayIndex, parts, storyNow, timeStr, toMinutes, WEEKDAYS, type StoryTime } from '../core/clock.ts';
import type { Archive } from '../core/types.ts';
import { forecast, weatherGlyph } from '../core/weather.ts';
import { h, icon, switchEl } from './dom.ts';
import { WIDE, type Phone, type View, type ViewFactory } from './phone.ts';
import { nav, nn, pav, sheet } from './social-views.ts';
import { split } from './split.ts';

function now(phone: Phone): StoryTime {
  const s = phone.app.state;
  return s ? storyNow(s as Archive, phone.app.chat()) : { minutes: Math.round(Date.now() / 60000), source: 'real' };
}

/** 手动设置剧情时间（也可以只改地点、天气） */
export async function clockSheet(phone: Phone): Promise<void> {
  const t = now(phone);
  const p = parts(t.minutes);
  const v = await sheet(
    phone,
    '设置剧情时间',
    [
      { label: '日期（年-月-日）', value: dateStr(p), placeholder: '2026-03-07' },
      { label: '时间（时:分）', value: timeStr(p), placeholder: '21:30' },
      { label: '地点（可选）', value: t.place ?? '', placeholder: '例如：江南小城 / 学校宿舍' },
      { label: '天气（可选，留空则按季节生成）', value: t.weather ?? '', placeholder: '例如：小雨' },
      { label: '架空历法写法（可选）', value: t.label ?? '', placeholder: '例如：天启三年三月初七' },
    ],
    '保存',
  );
  if (!v) return;
  const minutes = toMinutes(v[0] ?? '', v[1] || '00:00');
  if (minutes === null) return phone.toast('日期或时间格式不对，例如 2026-03-07 和 21:30');
  const r = await phone.app.setClock({ minutes, place: v[2] ?? '', weather: v[3] ?? '', label: v[4] ?? '' });
  phone.toast(r.ok ? '剧情时间已更新' : r.reason);
}

const KIND_GLYPH: Record<CalItem['kind'], Parameters<typeof icon>[0]> = { plan: 'clock', anniversary: 'heart2', festival: 'star', birthday: 'cake', reminder: 'note', activity: 'sparkle', date: 'heart', exam: 'book', work: 'bag' };
const FROM_LABEL: Record<CalItem['from'], string> = { user: '我添加的', story: '剧情里约好的', real: '节日', world: '世界书节日', person: '生日' };
const REPEAT_LABEL: Record<CalRepeat, string> = { none: '', weekly: '每周', monthly: '每月', yearly: '每年' };

// ---------- 日历 ----------

export function calendarView(phone: Phone): View {
  const app = phone.app;
  const pane = phone.creating;
  const wide = pane.width >= WIDE;
  const body = h('div', { class: 'sp-app-body sp-cal' });
  let view: { y: number; m: number } | null = null;
  let selected: number | null = null;
  const dayPanel = h('div', { class: 'sp-cal-daypanel' });
  // 展开时：左边月历，右边选中那天的安排；新建 / 编辑也在右栏打开
  const side = wide ? split(phone, pane, () => h('div', { class: 'sp-app-body sp-cal sp-cal-side' }, dayPanel)) : null;
  const openEditor = (f: ViewFactory) => (side ? side.open(f, { replace: true }) : void pane.push(f));
  const add = (date?: number) => openEditor(calEditView(null, date ?? selected ?? now(phone).minutes));
  const master = h(
    'div',
    { class: 'sp-master' },
    nav(phone, '日历', h('button', { class: 'sp-nav-btn', 'aria-label': '回到今天', title: '回到今天', onclick: () => ((view = null), (selected = null), render()) }, icon('calendar')), h('button', { class: 'sp-nav-btn', 'aria-label': '添加日程', title: '添加日程', onclick: () => add() }, icon('plus'))),
    body,
  );
  const el = h('div', { class: `sp-app-screen${wide ? ' sp-two-col sp-cal-wide' : ''}` }, master, side?.el ?? null);

  const render = () => {
    const s = app.state as Archive | null;
    if (!s) return body.replaceChildren(h('div', { class: 'sp-empty' }, '先在酒馆里打开一个聊天'));
    const chat = app.chat();
    const t = now(phone);
    const today = dayIndex(t.minutes);
    const tp = parts(t.minutes);
    view ??= { y: tp.y, m: tp.m };
    const first = toMinutes(`${view.y}-${view.m}-1`)!;
    const startWd = parts(first).wd;
    const daysIn = new Date(Date.UTC(view.y, view.m, 0)).getUTCDate();
    const sel = selected ?? t.minutes;
    const opts = { real: phone.settings.festivals };
    const cells: HTMLElement[] = [];
    for (let i = 0; i < startWd; i++) cells.push(h('span', { class: 'sp-cal-cell sp-cal-pad' }));
    for (let d = 1; d <= daysIn; d++) {
      const m = first + (d - 1) * 1440;
      const items = itemsOn(s, chat, m, opts);
      const l = lunarOf(m);
      const fest = items.find(i => i.kind === 'festival' || i.kind === 'birthday');
      const own = items.filter(i => i.kind !== 'festival' && i.kind !== 'birthday');
      const sub = wide && own[0] ? own[0].title : fest ? fest.title : l ? (l.dayNum === 1 ? l.month : l.day) : '';
      const isToday = dayIndex(m) === today;
      const isSel = dayIndex(m) === dayIndex(sel);
      cells.push(
        h(
          'button',
          {
            class: `sp-cal-cell${isToday ? ' sp-today' : ''}${isSel ? ' sp-sel' : ''}${fest ? ' sp-fest' : ''}${wide && own[0] ? ' sp-has-own' : ''}`,
            title: '点一下查看，双击添加日程',
            onclick: () => {
              selected = m;
              render();
              side?.clear();
            },
            ondblclick: () => add(m),
          },
          h('span', { class: 'sp-cal-num' }, String(d)),
          h('span', { class: 'sp-cal-sub' }, sub.length > (wide ? 6 : 4) ? sub.slice(0, wide ? 6 : 4) : sub),
          items.some(i => i.kind !== 'festival') ? h('i', { class: 'sp-cal-dot' }) : null,
        ),
      );
    }
    const sp = parts(sel);
    const sl = lunarOf(sel);
    const dayItems = itemsOn(s, chat, sel, opts);
    const editable = new Set(calendarItems(s, chat).map(i => i.id));
    const who = (ids?: string[]) => (ids?.length ? `和 ${ids.map(x => s.contacts[x]?.remark || s.people[x]?.name || '').filter(Boolean).join('、')}` : '');
    const itemRow = (it: CalItem, when?: string) =>
      h(
        'li',
        null,
        h(
          'button',
          { class: 'sp-row sp-row-compact sp-cal-item', onclick: () => (editable.has(it.id) ? openEditor(calEditView(it.id, sel)) : phone.toast(it.from === 'real' ? '节日不能修改' : it.from === 'person' ? '生日在人物资料里改' : '这条不能修改')) },
          h('span', { class: `sp-cal-ic sp-k-${it.kind}` }, icon(KIND_GLYPH[it.kind] ?? 'clock', 16)),
          h(
            'div',
            { class: 'sp-row-main' },
            h('div', { class: 'sp-row-name' }, it.title),
            h('div', { class: 'sp-row-sub' }, [when, it.time ? `${it.time}${it.end ? `–${it.end}` : ''}` : '', it.place ? `@${it.place}` : '', who(it.people), REPEAT_LABEL[it.repeat], FROM_LABEL[it.from], it.note].filter(Boolean).join(' · ')),
          ),
          editable.has(it.id) ? icon('chevron', 14) : null,
        ),
      );
    const soon = upcoming(s, chat, t.minutes, 30, opts).filter(u => u.inDays > 0 || dayIndex(sel) !== today).slice(0, 12);
    const top = [
      t.source === 'real' ? h('button', { class: 'sp-cal-warn', onclick: () => void clockSheet(phone).then(render) }, '还不知道剧情时间，暂时按现实日期显示。点这里设置剧情时间') : null,
      h(
        'div',
        { class: 'sp-cal-head' },
        h('button', { class: 'sp-nav-btn', 'aria-label': '上个月', onclick: () => ((view = view!.m === 1 ? { y: view!.y - 1, m: 12 } : { y: view!.y, m: view!.m - 1 }), render()) }, icon('back', 18)),
        h('div', { class: 'sp-cal-title' }, `${view.y}年${view.m}月`, t.label ? h('small', null, t.label) : null),
        h('button', { class: 'sp-nav-btn sp-flip', 'aria-label': '下个月', onclick: () => ((view = view!.m === 12 ? { y: view!.y + 1, m: 1 } : { y: view!.y, m: view!.m + 1 }), render()) }, icon('chevron', 18)),
      ),
      h('div', { class: 'sp-cal-week' }, ['日', '一', '二', '三', '四', '五', '六'].map(x => h('span', null, x))),
      h('div', { class: 'sp-cal-grid' }, cells),
    ];
    const day = [
      h('div', { class: 'sp-cal-day' }, `${sp.m}月${sp.d}日 ${WEEKDAYS[sp.wd]}`, sl ? h('span', null, `农历${sl.month}${sl.day}`) : null, h('button', { class: 'sp-cal-add', onclick: () => add(sel) }, icon('plus', 14), '添加')),
      dayItems.length ? h('ul', { class: 'sp-list sp-rounded' }, dayItems.map(i => itemRow(i))) : h('button', { class: 'sp-cal-none', onclick: () => add(sel) }, '这天没有安排，点这里添加'),
      soon.length ? h('div', { class: 'sp-section-title' }, '接下来') : null,
      soon.length
        ? h(
            'ul',
            { class: 'sp-list sp-rounded' },
            soon.map(u => {
              const p = parts(u.minutes);
              return itemRow(u.item, u.inDays === 0 ? '今天' : u.inDays === 1 ? '明天' : `${p.m}月${p.d}日 ${WEEKDAYS[p.wd]}（${u.inDays} 天后）`);
            }),
          )
        : null,
    ];
    if (wide) {
      body.replaceChildren(...nn(...top));
      dayPanel.replaceChildren(...nn(...day));
    } else body.replaceChildren(...nn(...top, ...day));
  };
  render();
  return {
    el,
    update: () => {
      render();
      side?.update();
    },
    destroy: () => side?.destroy(),
    ...(side ? { showDetail: (f: ViewFactory) => side.open(f) } : {}),
  };
}

/** 新建 / 编辑日程 */
function calEditView(itemId: string | null, date: number): ViewFactory {
  return (phone: Phone): View => {
    const app = phone.app;
    const back = phone.backFn(phone.creating);
    const s = app.state as Archive;
    const it = itemId ? calendarItems(s, app.chat()).find(i => i.id === itemId) : undefined;
    let kind: CalKind = it?.kind ?? 'activity';
    const people = new Set(it?.people ?? []);
    const dp = parts(date);
    const fullDate = it ? (it.date.length === 5 ? `${dp.y}-${it.date}` : it.date) : dateStr(dp);
    const title = h('input', { class: 'sp-field sp-cal-title-in', placeholder: '标题，例如：和林澈去看比赛', value: it?.title ?? '' }) as HTMLInputElement;
    const dateIn = h('input', { class: 'sp-field', type: 'date', value: fullDate }) as HTMLInputElement;
    const allDay = !it?.time;
    const timeIn = h('input', { class: 'sp-field', type: 'time', value: it?.time ?? '19:00' }) as HTMLInputElement;
    const endIn = h('input', { class: 'sp-field', type: 'time', value: it?.end ?? '' }) as HTMLInputElement;
    const timeRow = h('div', { class: `sp-cal-times${allDay ? ' sp-hidden' : ''}` }, h('label', { class: 'sp-label' }, '开始', timeIn), h('label', { class: 'sp-label' }, '结束（可选）', endIn));
    let isAllDay = allDay;
    const place = h('input', { class: 'sp-field', placeholder: '例如：市体育馆', value: it?.place ?? '' }) as HTMLInputElement;
    const note = h('textarea', { class: 'sp-field', rows: 2, placeholder: '备注（可选）', value: it?.note ?? '' }) as HTMLTextAreaElement;
    const repeat = h('select', { class: 'sp-set-select' }, (['none', 'weekly', 'monthly', 'yearly'] as CalRepeat[]).map(r => h('option', { value: r, selected: (it?.repeat ?? 'none') === r }, r === 'none' ? '不重复' : REPEAT_LABEL[r]))) as HTMLSelectElement;
    const tell = h('input', { type: 'checkbox', class: 'sp-check' }) as HTMLInputElement;
    const kinds = h('div', { class: 'sp-cal-kinds' });
    const drawKinds = () =>
      kinds.replaceChildren(
        ...USER_KINDS.map(([k, l]) =>
          h('button', { class: `sp-chip${k === kind ? ' sp-on' : ''}`, onclick: () => ((kind = k), k === 'anniversary' && (repeat.value = 'yearly'), drawKinds()) }, icon(KIND_GLYPH[k], 13), l),
        ),
      );
    drawKinds();
    const contacts = Object.values(s.people).filter(p => s.contacts[p.id] && !p.status);
    const peopleList = h(
      'div',
      { class: 'sp-cal-people' },
      contacts.length
        ? contacts.map(p =>
            h(
              'label',
              { class: 'sp-cal-person' },
              h('input', { type: 'checkbox', class: 'sp-check', checked: people.has(p.id), onchange: (e: Event) => ((e.target as HTMLInputElement).checked ? people.add(p.id) : people.delete(p.id)) }),
              pav(s, p.id, 26),
              h('span', null, s.contacts[p.id]?.remark || p.name),
            ),
          )
        : h('div', { class: 'sp-hint' }, '还没有联系人'),
    );
    const save = async () => {
      const input = {
        ...(it ? { item: it.id } : {}),
        title: title.value,
        date: dateIn.value,
        ...(isAllDay ? {} : { time: timeIn.value, end: endIn.value }),
        place: place.value,
        note: note.value,
        kind,
        repeat: repeat.value,
        people: [...people],
      };
      const r = await app.addCalendar(input);
      if (!r.ok) return phone.toast(r.reason);
      if (tell.checked && people.size) {
        const p = parts(toMinutes(dateIn.value) ?? date);
        const desc = [`${p.m}月${p.d}日 ${WEEKDAYS[p.wd]}${isAllDay ? '' : ` ${timeIn.value}${endIn.value ? `–${endIn.value}` : ''}`}`, place.value ? `地点：${place.value}` : '', note.value].filter(Boolean).join('\n');
        for (const pid of people) await app.sendShare({ dm: pid }, { source: 'calendar', title: title.value.trim(), desc });
        phone.toast(`已保存，并发给了 ${people.size} 个人`);
      } else phone.toast(it ? '已保存' : '已添加');
      back();
    };
    const el = h(
      'div',
      { class: 'sp-app-screen' },
      nav(phone, it ? '编辑日程' : '新建日程', h('button', { class: 'sp-nav-text', onclick: () => void save() }, it ? '保存' : '添加')),
      h(
        'div',
        { class: 'sp-app-body sp-form sp-cal-edit' },
        title,
        kinds,
        h('div', { class: 'sp-set-group' }, h('label', { class: 'sp-set-row' }, h('span', { class: 'sp-set-label' }, '日期'), dateIn), h('div', { class: 'sp-set-row' }, h('span', { class: 'sp-set-label' }, '全天'), switchEl(allDay, v => ((isAllDay = v), timeRow.classList.toggle('sp-hidden', v)))), timeRow, h('div', { class: 'sp-set-row' }, h('span', { class: 'sp-set-label' }, '重复'), repeat)),
        h('label', { class: 'sp-label' }, '地点', place),
        h('div', { class: 'sp-label' }, '和谁一起'),
        peopleList,
        h('label', { class: 'sp-check-row' }, tell, '保存后把日程发给选中的人（对方会看到并可能回复）'),
        note,
        h('p', { class: 'sp-hint' }, '自己添加的日程不会随剧情回退消失。只有发给对方或在正文里提到，人物才知道这件事。'),
        it
          ? h(
              'button',
              {
                class: 'sp-cell sp-danger',
                onclick: async () => {
                  if (!confirm(`删除「${it.title}」？`)) return;
                  phone.toast((await app.removeCalendar(it.id)).ok ? '已删除' : '删除失败');
                  back();
                },
              },
              '删除日程',
            )
          : null,
      ),
    );
    setTimeout(() => !it && title.focus(), 0);
    return { el };
  };
}

// ---------- 天气 ----------

/** 一天里的气温曲线：凌晨最低，下午两点最高 */
function tempAt(lo: number, hi: number, hour: number): number {
  const x = Math.cos(((hour - 14) / 24) * 2 * Math.PI);
  return Math.round(lo + ((hi - lo) * (x + 1)) / 2);
}

export function weatherView(phone: Phone): View {
  const body = h('div', { class: 'sp-app-body sp-wx' });
  const el = h('div', { class: 'sp-app-screen sp-wx-screen' }, nav(phone, '', h('button', { class: 'sp-nav-btn', 'aria-label': '修改地点和天气', title: '修改剧情时间、地点、天气', onclick: () => void clockSheet(phone) }, icon('edit'))), body);
  const render = () => {
    const t = now(phone);
    const p = parts(t.minutes);
    const place = t.place || '当前地点';
    const days = forecast(t.place ?? '', t.minutes, 7, t.weather);
    const today = days[0]!;
    const cur = tempAt(today.lo, today.hi, p.hh + p.mm / 60);
    const night = p.hh < 6 || p.hh >= 19;
    el.dataset.sky = `${weatherGlyph(String(today.cond))}${night ? '-night' : ''}`;
    const hours = Array.from({ length: 12 }, (_, i) => {
      const hh = (p.hh + i) % 24;
      const d = days[p.hh + i >= 24 ? 1 : 0]!;
      return h('div', { class: 'sp-wx-hour' }, h('span', null, i === 0 ? '现在' : `${hh}时`), icon(weatherGlyph(String(d.cond)), 20), h('b', null, `${tempAt(d.lo, d.hi, hh)}°`));
    });
    const lo = Math.min(...days.map(d => d.lo));
    const hi = Math.max(...days.map(d => d.hi));
    body.replaceChildren(
      h('div', { class: 'sp-wx-top' }, h('div', { class: 'sp-wx-place' }, place), h('div', { class: 'sp-wx-temp' }, `${cur}°`), h('div', { class: 'sp-wx-cond' }, String(today.cond)), h('div', { class: 'sp-wx-range' }, `最高 ${today.hi}° 最低 ${today.lo}°`)),
      h('p', { class: 'sp-wx-note' }, t.source === 'real' ? '还不知道剧情时间和地点，暂时按现实日期估算。点右上角可以设置。' : !t.place ? '正文里还没提到地点，点右上角可以补上。' : ''),
      h('div', { class: 'sp-wx-card' }, h('div', { class: 'sp-wx-card-title' }, today.fromStory ? '今天的天气来自剧情' : '逐小时预报'), h('div', { class: 'sp-wx-hours' }, hours)),
      h(
        'div',
        { class: 'sp-wx-card' },
        h('div', { class: 'sp-wx-card-title' }, '7 天预报'),
        days.map((d, i) => {
          const dp = parts(d.day * 1440);
          const left = ((d.lo - lo) / Math.max(1, hi - lo)) * 100;
          const width = ((d.hi - d.lo) / Math.max(1, hi - lo)) * 100;
          return h(
            'div',
            { class: 'sp-wx-day' },
            h('span', { class: 'sp-wx-dname' }, i === 0 ? '今天' : WEEKDAYS[dp.wd]!.replace('星期', '周')),
            h('span', { class: 'sp-wx-dic' }, icon(weatherGlyph(String(d.cond)), 18)),
            h('span', { class: 'sp-wx-lo' }, `${d.lo}°`),
            h('span', { class: 'sp-wx-bar' }, h('i', { style: { left: `${left}%`, width: `${Math.max(8, width)}%` } })),
            h('span', { class: 'sp-wx-hi' }, `${d.hi}°`),
          );
        }),
      ),
      h('p', { class: 'sp-wx-note' }, '天气按剧情日期和地点生成，同一天打开不会变；正文里写了天气就以正文为准。'),
    );
  };
  render();
  return { el, update: render, dark: true };
}
