/**
 * 日历、天气，以及手动设置剧情时间的弹窗。
 */
import { calendarItems, itemsOn, lunarOf, upcoming, type CalItem } from '../core/calendar.ts';
import { dateStr, dayIndex, parts, storyNow, timeStr, toMinutes, WEEKDAYS, type StoryTime } from '../core/clock.ts';
import type { Archive } from '../core/types.ts';
import { forecast, weatherGlyph } from '../core/weather.ts';
import { h, icon } from './dom.ts';
import type { Phone, View } from './phone.ts';
import { nav, sheet } from './social-views.ts';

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

const KIND_GLYPH: Record<CalItem['kind'], Parameters<typeof icon>[0]> = { plan: 'clock', anniversary: 'heart2', festival: 'star', birthday: 'cake', reminder: 'note' };
const FROM_LABEL: Record<CalItem['from'], string> = { user: '我添加的', story: '剧情里约好的', real: '节日', world: '世界书节日', person: '生日' };

// ---------- 日历 ----------

export function calendarView(phone: Phone): View {
  const app = phone.app;
  const body = h('div', { class: 'sp-app-body sp-cal' });
  let view: { y: number; m: number } | null = null;
  let selected: number | null = null;
  const add = async () => {
    const t = now(phone);
    const v = await sheet(
      phone,
      '添加日程',
      [
        { label: '标题', placeholder: '例如：和林澈去看比赛' },
        { label: '日期（年-月-日）', value: dateStr(parts(selected ?? t.minutes)) },
        { label: '时间（可选）', placeholder: '14:00' },
        { label: '备注（可选）' },
      ],
      '添加',
      { label: '每年重复（纪念日）', key: 'yearly' },
    );
    if (!v) return;
    const r = await app.addCalendar({ title: v[0] ?? '', date: v[1] ?? '', ...(v[2] ? { time: v[2] } : {}), ...(v[3] ? { note: v[3] } : {}), kind: v[4] ? 'anniversary' : 'plan', yearly: !!v[4] });
    phone.toast(r.ok ? '已添加' : r.reason);
    render();
  };
  const el = h(
    'div',
    { class: 'sp-app-screen' },
    nav(phone, '日历', h('button', { class: 'sp-nav-btn', 'aria-label': '回到今天', title: '回到今天', onclick: () => ((view = null), (selected = null), render()) }, icon('calendar')), h('button', { class: 'sp-nav-btn', 'aria-label': '添加日程', onclick: () => void add() }, icon('plus'))),
    body,
  );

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
      const sub = fest ? fest.title : l ? (l.dayNum === 1 ? l.month : l.day) : '';
      const isToday = dayIndex(m) === today;
      const isSel = dayIndex(m) === dayIndex(sel);
      cells.push(
        h(
          'button',
          { class: `sp-cal-cell${isToday ? ' sp-today' : ''}${isSel ? ' sp-sel' : ''}${fest ? ' sp-fest' : ''}`, onclick: () => ((selected = m), render()) },
          h('span', { class: 'sp-cal-num' }, String(d)),
          h('span', { class: 'sp-cal-sub' }, sub.length > 4 ? sub.slice(0, 4) : sub),
          items.some(i => i.kind !== 'festival') ? h('i', { class: 'sp-cal-dot' }) : null,
        ),
      );
    }
    const sp = parts(sel);
    const sl = lunarOf(sel);
    const dayItems = itemsOn(s, chat, sel, opts);
    const userIds = new Set(calendarItems(s, chat).map(i => i.id));
    const itemRow = (it: CalItem, when?: string) =>
      h(
        'li',
        null,
        h(
          'div',
          { class: 'sp-row sp-row-compact sp-cal-item' },
          h('span', { class: `sp-cal-ic sp-k-${it.kind}` }, icon(KIND_GLYPH[it.kind], 16)),
          h('div', { class: 'sp-row-main' }, h('div', { class: 'sp-row-name' }, it.title), h('div', { class: 'sp-row-sub' }, [when, it.time, FROM_LABEL[it.from], it.note].filter(Boolean).join(' · '))),
          userIds.has(it.id)
            ? h('button', { class: 'sp-mini-btn sp-danger', onclick: async () => confirm(`删除「${it.title}」？`) && (phone.toast((await app.removeCalendar(it.id)).ok ? '已删除' : '删除失败'), render()) }, '删除')
            : null,
        ),
      );
    const soon = upcoming(s, chat, t.minutes, 30, opts).filter(u => u.inDays > 0 || dayIndex(sel) !== today).slice(0, 12);
    const parts_: (HTMLElement | null)[] = [
        t.source === 'real'
          ? h('button', { class: 'sp-cal-warn', onclick: () => void clockSheet(phone).then(render) }, '还不知道剧情时间，暂时按现实日期显示。点这里设置剧情时间')
          : null,
        h(
          'div',
          { class: 'sp-cal-head' },
          h('button', { class: 'sp-nav-btn', 'aria-label': '上个月', onclick: () => ((view = view!.m === 1 ? { y: view!.y - 1, m: 12 } : { y: view!.y, m: view!.m - 1 }), render()) }, icon('back', 18)),
          h('div', { class: 'sp-cal-title' }, `${view.y}年${view.m}月`, t.label ? h('small', null, t.label) : null),
          h('button', { class: 'sp-nav-btn sp-flip', 'aria-label': '下个月', onclick: () => ((view = view!.m === 12 ? { y: view!.y + 1, m: 1 } : { y: view!.y, m: view!.m + 1 }), render()) }, icon('chevron', 18)),
        ),
        h('div', { class: 'sp-cal-week' }, ['日', '一', '二', '三', '四', '五', '六'].map(x => h('span', null, x))),
        h('div', { class: 'sp-cal-grid' }, cells),
        h('div', { class: 'sp-cal-day' }, `${sp.m}月${sp.d}日 ${WEEKDAYS[sp.wd]}`, sl ? h('span', null, `农历${sl.month}${sl.day}`) : null),
        dayItems.length ? h('ul', { class: 'sp-list sp-rounded' }, dayItems.map(i => itemRow(i))) : h('div', { class: 'sp-cal-none' }, '这天没有安排'),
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
    body.replaceChildren(...parts_.filter((x): x is HTMLElement => !!x));
  };
  render();
  return { el, update: render };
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
