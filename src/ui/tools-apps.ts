/** 第四阶段的小工具：备忘录、收藏、相册、全局搜索。都可以分享给人物。 */
import { menuAt } from './menu.ts';
import { ask } from './confirm.ts';
import { isEventEffective, idSet } from '../core/archive.ts';
import { calendarItems } from '../core/calendar.ts';
import { chatTimeLabel, timeline } from '../core/clock.ts';
import { momentStates } from '../core/social.ts';
import { squareState } from '../core/square.ts';
import { shopState } from '../core/shop.ts';
import type { Archive, Fav, FavKind, MemoNote, PhoneEvent } from '../core/types.ts';
import { displayName } from '../core/views.ts';
import { deleteImage, imageUrl, listImages, updateImage, type AssetInfo } from './assets.ts';
import { avatarColor, h, icon, longPress } from './dom.ts';
import { WIDE, type Phone, type View, type ViewFactory } from './phone.ts';
import { nav, nn, sheet } from './social-views.ts';
import { openShare, popMenu } from './chat-view.ts';
import { uploadAssets } from './library.ts';
import { openConversation, openMoments, appTitle } from './apps.ts';
import { postView } from './square-app.ts';
import { itemView, orderView } from './shop-app.ts';
import { bookView } from './reader-app.ts';
import { listBooks } from './books.ts';
import { calendarView } from './time-views.ts';
import { mailPartyName, mailState } from '../core/mail.ts';
import { callState } from '../core/calls.ts';
import { readView as mailReadView } from './mail-app.ts';
import { callDetailView } from './calls-app.ts';

const fmtDate = (ms: number) => {
  const d = new Date(ms);
  return `${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/** 搜索结果里高亮关键词 */
function mark(text: string, q: string, max = 80): (Node | string)[] {
  const i = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
  if (i < 0) return [text.slice(0, max)];
  const start = Math.max(0, i - 20);
  const pre = (start ? '…' : '') + text.slice(start, i);
  return [pre, h('mark', null, text.slice(i, i + q.length)), text.slice(i + q.length, i + q.length + max - pre.length)];
}

// ---------- 备忘录 ----------

export function notesApp(phone: Phone): View {
  const pane = phone.creating;
  const wide = pane.width >= WIDE;
  let q = '';
  const filter = h('input', { class: 'sp-field sp-nt-search', placeholder: '搜索备忘录', 'aria-label': '搜索备忘录' }) as HTMLInputElement;
  filter.addEventListener('input', () => ((q = filter.value.trim()), render()));
  const list = h('div', { class: 'sp-nt-list' });
  const detail = h('div', { class: 'sp-detail' });
  const open = (id?: string) => {
    if (wide) {
      phone.creating = pane;
      phone.embedding = true;
      try {
        detail.replaceChildren(noteEditor(id)(phone).el);
      } finally {
        phone.embedding = false;
      }
    } else pane.push(noteEditor(id));
  };
  const master = h(
    'div',
    { class: 'sp-master' },
    nav(phone, appTitle('notes'), h('button', { class: 'sp-nav-btn', 'aria-label': '新建备忘录', onclick: () => open() }, icon('edit'))),
    h('div', { class: 'sp-app-body sp-nt' }, filter, list),
  );
  const el = h('div', { class: `sp-app-screen${wide ? ' sp-two-col' : ''}` }, master, wide ? detail : null);
  if (wide) detail.append(h('div', { class: 'sp-empty' }, '选一条备忘录，或点右上角新建'));
  const render = () => {
    const notes = [...(phone.app.state?.notes ?? [])].filter(n => !q || `${n.title}\n${n.text}`.toLowerCase().includes(q.toLowerCase())).sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updated - a.updated);
    list.replaceChildren(
      ...(notes.length
        ? notes.map(n =>
            h(
              'button',
              { class: 'sp-nt-item', onclick: () => open(n.id) },
              h('b', null, n.pinned ? h('span', { class: 'sp-nt-pin' }, icon('star', 12)) : null, n.title || n.text.split('\n')[0]?.slice(0, 30) || '无标题'),
              h('span', null, h('time', null, fmtDate(n.updated)), ` ${n.text.replace(/\s+/g, ' ').slice(0, 60)}`),
            ),
          )
        : [h('div', { class: 'sp-empty' }, q ? '没有找到' : '还没有备忘录。只有你自己看得到，分享了别人才知道。')]),
    );
  };
  render();
  return { el, update: render };
}

function noteEditor(id?: string): ViewFactory {
  return (phone: Phone): View => {
    const app = phone.app;
    const n: MemoNote | undefined = id ? app.state?.notes?.find(x => x.id === id) : undefined;
    let noteId = n?.id;
    const title = h('input', { class: 'sp-nt-title', placeholder: '标题', value: n?.title ?? '' }) as HTMLInputElement;
    const text = h('textarea', { class: 'sp-nt-text', placeholder: '写点什么…', value: n?.text ?? '' }) as HTMLTextAreaElement;
    const stamp = h('div', { class: 'sp-nt-stamp' }, n ? `编辑于 ${fmtDate(n.updated)}` : '新备忘录');
    let timer: ReturnType<typeof setTimeout> | undefined;
    const save = async () => {
      clearTimeout(timer);
      if (!title.value.trim() && !text.value.trim()) return;
      const r = await app.saveNote({ ...(noteId ? { id: noteId } : {}), title: title.value, text: text.value });
      if (r.ok) {
        noteId ??= r.eventId;
        stamp.textContent = `已保存 ${fmtDate(Date.now())}`;
      }
    };
    const later = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void save(), 600);
    };
    title.addEventListener('input', later);
    text.addEventListener('input', later);
    const more = h('button', { class: 'sp-nav-btn', 'aria-label': '更多' }, icon('more'));
    more.addEventListener('click', () => {
      const cur = noteId ? app.state?.notes?.find(x => x.id === noteId) : undefined;
      popMenu(phone, phone.activePane, more, [
        { label: '分享给…', glyph: 'share', run: () => void save().then(() => openShare(phone, { source: 'note', title: title.value.trim() || '备忘录', desc: text.value.slice(0, 600) })) },
        ...(cur ? [{ label: cur.pinned ? '取消置顶' : '置顶', glyph: 'star' as const, run: () => void app.saveNote({ id: cur.id, title: title.value, text: text.value, pinned: !cur.pinned }) }] : []),
        { label: '收藏', glyph: 'star', run: () => void app.addFav({ kind: 'note', title: title.value.trim() || '备忘录', desc: text.value.slice(0, 1500), ...(noteId ? { ref: noteId } : {}) }).then(r => phone.toast(r.ok ? '已收藏' : r.reason)) },
        ...(noteId ? [{ label: '删除', glyph: 'trash' as const, danger: true, run: async () => (await ask('删除这条备忘录？')) && void app.deleteNote(noteId!).then(() => phone.backFn(phone.activePane)()) }] : []),
      ]);
    });
    const el = h('div', { class: 'sp-app-screen sp-nt-edit' }, nav(phone, '', more), h('div', { class: 'sp-app-body' }, stamp, title, text));
    if (!n) setTimeout(() => title.focus(), 0);
    return { el, destroy: () => void save() };
  };
}

// ---------- 收藏 ----------

const FAV_LABEL: Record<FavKind, [string, Parameters<typeof icon>[0]]> = {
  msg: ['聊天', 'chat'],
  link: ['链接', 'link'],
  moment: ['朋友圈', 'moments'],
  square: ['广场', 'square'],
  shop: ['商品', 'bag'],
  book: ['书摘', 'book'],
  photo: ['照片', 'photo'],
  note: ['备忘录', 'note'],
};

export function favsApp(phone: Phone): View {
  const pane = phone.creating;
  let kind: FavKind | 'all' | 'marks' = 'all';
  const body = h('div', { class: 'sp-app-body sp-fav' });
  const el = h('div', { class: 'sp-app-screen' }, nav(phone, appTitle('favorites')), body);
  // 阅读里划的线也在这里（书摘），不用再去每本书里找
  let marks: { book: string; title: string; ch: string; text: string; at: number }[] = [];
  const loadMarks = () =>
    void listBooks()
      .then(bs => {
        marks = bs.flatMap(b => b.marks.map(m => ({ book: b.id, title: b.title, ch: b.chapters[m.ch] ?? '', text: m.text, at: m.at }))).sort((x, y) => y.at - x.at);
        render();
      })
      .catch(() => {});
  const render = () => {
    const all = phone.app.state?.favs ?? [];
    const kinds = [...new Set(all.map(f => f.kind))];
    const list = all.filter(f => kind === 'all' || f.kind === kind);
    body.replaceChildren(
      ...nn(
        kinds.length > 1 || marks.length
          ? h(
              'div',
              { class: 'sp-shop-cats' },
              h('button', { class: `sp-chip${kind === 'all' ? ' sp-on' : ''}`, onclick: () => ((kind = 'all'), render()) }, '全部'),
              kinds.map(k => h('button', { class: `sp-chip${kind === k ? ' sp-on' : ''}`, onclick: () => ((kind = k), render()) }, FAV_LABEL[k][0])),
              marks.length ? h('button', { class: `sp-chip${kind === 'marks' ? ' sp-on' : ''}`, onclick: () => ((kind = 'marks'), render()) }, `书摘 · ${marks.length}`) : null,
            )
          : null,
        ...(kind === 'marks'
          ? marks.map(m => h('button', { class: 'sp-fav-item', onclick: () => pane.push(bookView(m.book)) }, h('div', { class: 'sp-fav-text' }, m.text), h('div', { class: 'sp-fav-meta' }, icon('book', 13), h('span', null, `《${m.title}》${m.ch ? ` · ${m.ch}` : ''}`.slice(0, 40)), h('time', null, fmtDate(m.at)))))
          : list.length
          ? list.map(f =>
              longPress(
                h(
                  'button',
                  { class: 'sp-fav-item', onclick: () => pane.push(favView(f.id)) },
                  h('div', { class: 'sp-fav-text' }, f.desc || f.title),
                  h('div', { class: 'sp-fav-meta' }, icon(FAV_LABEL[f.kind][1], 13), h('span', null, [f.from, f.title].filter(Boolean).join(' · ').slice(0, 40)), h('time', null, fmtDate(f.at))),
                ),
                el => menuAt(phone, el, [{ label: '打开', glyph: 'star', run: () => pane.push(favView(f.id)) }, { label: '取消收藏', glyph: 'trash', danger: true, run: async () => (await ask('取消收藏？')) && void phone.app.removeFav(f.id) }]),
              ),
            )
          : [h('div', { class: 'sp-empty' }, '还没有收藏。聊天消息长按就能收藏，长按收藏可以取消。')]),
      ),
    );
  };
  render();
  loadMarks();
  return { el, update: render };
}

function favView(id: string): ViewFactory {
  return (phone: Phone): View => {
    const back = phone.backFn(phone.creating);
    const body = h('div', { class: 'sp-app-body sp-form sp-fav-detail' });
    const el = h('div', { class: 'sp-app-screen' }, nav(phone, '收藏'), body);
    const render = () => {
      const f: Fav | undefined = phone.app.state?.favs?.find(x => x.id === id);
      if (!f) return body.replaceChildren(h('div', { class: 'sp-empty' }, '已删除'));
      const s = phone.app.state!;
      const src = f.kind === 'msg' || f.kind === 'link' || (f.kind === 'photo' && f.ref?.startsWith('ev_')) ? s.events.find(e => e.id === f.ref) : undefined;
      body.replaceChildren(
        ...nn(
          h('div', { class: 'sp-fav-meta' }, icon(FAV_LABEL[f.kind][1], 14), h('span', null, `${FAV_LABEL[f.kind][0]} · ${f.title}`), h('time', null, fmtDate(f.at))),
          f.image ? h('div', { class: 'sp-ph-big', dataset: { asset: f.image } }) : null,
          h('p', { class: 'sp-share-text' }, f.desc),
          src ? h('button', { class: 'sp-btn-plain', onclick: () => openConversation(phone, src.payload.group ? String(src.payload.group) : src.actor === 'user' ? String(src.payload.to) : src.actor, !!src.payload.group) }, '回到聊天') : null,
          h('button', { class: 'sp-btn-primary', onclick: () => openShare(phone, { source: f.kind === 'book' ? 'book' : 'fav', title: f.title, desc: f.desc, ...(f.from ? { author: f.from } : {}) }) }, '分享给…'),
          h('button', { class: 'sp-cell sp-danger', onclick: async () => (await ask('取消收藏？')) && void phone.app.removeFav(f.id).then(() => back()) }, '取消收藏'),
        ),
      );
      for (const b of body.querySelectorAll<HTMLElement>('[data-asset]')) void imageUrl(b.dataset.asset).then(u => u && (b.style.backgroundImage = `url("${u}")`));
    };
    render();
    return { el, update: render };
  };
}

// ---------- 相册 ----------

interface Photo {
  key: string;
  desc: string;
  from: string;
  where: string;
  at?: number;
  /** 本机照片 */
  asset?: AssetInfo;
  event?: PhoneEvent;
  open?: () => void;
}

function collectPhotos(phone: Phone, assets: AssetInfo[]): Photo[] {
  const a = phone.app.state as Archive | null;
  const out: Photo[] = assets.map(x => ({ key: x.id, desc: x.name, from: '我', where: '我的照片', asset: x }));
  if (!a) return out;
  const chat = phone.app.chat();
  const tl = timeline(a, chat);
  const who = (id: string) => (id === 'user' ? '我' : displayName(a, id));
  for (const e of a.events) {
    if (!isEventEffective(a, e, chat) || idSet(a.deletedEvents).has(e.id)) continue;
    if ((e.type === 'dm.send' || e.type === 'group.send') && e.payload.kind === 'image') {
      const key = e.payload.group ? String(e.payload.group) : e.actor === 'user' ? String(e.payload.to) : e.actor;
      out.push({ key: e.id, desc: String(e.payload.text ?? ''), from: who(e.actor), where: e.payload.group ? '群聊' : '聊天', at: tl.at.get(e.id), event: e, open: () => openConversation(phone, key, !!e.payload.group) });
    }
  }
  for (const m of momentStates(a, chat)) if (m.image) out.push({ key: m.id, desc: m.image, from: who(m.actor), where: '朋友圈', at: tl.at.get(m.id), open: () => openMoments(phone) });
  for (const p of squareState(a, chat).posts.values()) if (p.image && (p.author === 'user' || squareState(a, chat).accounts.get(p.author)?.person)) out.push({ key: p.id, desc: p.image, from: p.author === 'user' ? '我' : (squareState(a, chat).accounts.get(p.author)?.name ?? ''), where: '广场', at: tl.at.get(p.id), open: () => phone.activePane.push(postView(p.id)) });
  return out;
}

export function photosApp(phone: Phone): View {
  const pane = phone.creating;
  let tab = '全部';
  const body = h('div', { class: 'sp-app-body sp-ph' });
  const upload = async () => {
    const ids = await uploadAssets(phone, 'photo', true);
    if (ids.length) phone.toast(`已存入 ${ids.length} 张`);
    void render();
  };
  const el = h('div', { class: 'sp-app-screen' }, nav(phone, appTitle('photos'), h('button', { class: 'sp-nav-btn', 'aria-label': '添加照片', title: '添加照片', onclick: () => void upload() }, icon('plus'))), body);
  const render = async () => {
    const assets = await listImages('photo').catch(() => [] as AssetInfo[]);
    const all = collectPhotos(phone, assets);
    const tabs = ['全部', ...new Set(all.map(p => p.where))];
    const list = all.filter(p => tab === '全部' || p.where === tab);
    body.replaceChildren(
      h('div', { class: 'sp-shop-cats' }, tabs.map(t => h('button', { class: `sp-chip${tab === t ? ' sp-on' : ''}`, onclick: () => ((tab = t), void render()) }, t))),
      list.length
        ? h(
            'div',
            { class: 'sp-ph-grid' },
            list.map(p => {
              const tile = h('button', { class: 'sp-ph-tile', title: p.desc, onclick: () => pane.push(photoView(p)) }, p.asset ? null : h('span', null, p.desc));
              if (p.asset) void imageUrl(p.asset.id).then(u => u && (tile.style.backgroundImage = `url("${u}")`));
              else tile.style.background = `linear-gradient(150deg, color-mix(in srgb, ${avatarColor(p.desc)} 35%, #fff), color-mix(in srgb, ${avatarColor(p.from)} 55%, #fff))`;
              return tile;
            }),
          )
        : h('div', { class: 'sp-empty' }, '还没有照片。聊天、朋友圈里的图片会自动出现在这里，也可以点右上角加自己的照片。头像、壁纸、表情这些装扮用的图片在 设置 → 数据与存储 → 素材库。'),
    );
  };
  void render();
  return { el, update: () => void render() };
}

function photoView(p: Photo): ViewFactory {
  return (phone: Phone): View => {
    const back = phone.backFn(phone.creating);
    const big = h('div', { class: 'sp-ph-big' }, p.asset ? null : h('span', null, p.desc));
    if (p.asset) void imageUrl(p.asset.id).then(u => u && (big.style.backgroundImage = `url("${u}")`));
    else big.style.background = `linear-gradient(150deg, color-mix(in srgb, ${avatarColor(p.desc)} 35%, #fff), color-mix(in srgb, ${avatarColor(p.from)} 55%, #fff))`;
    const descEl = h('p', { class: 'sp-share-text' }, p.desc);
    const now = phone.app.state ? timeline(phone.app.state, phone.app.chat()).now.minutes : 0;
    const share = async () => {
      let desc = p.desc;
      if (p.asset) {
        // 模型看不到图片本身：分享前确认一段描述
        const v = await sheet(phone, '描述这张照片', [{ label: 'TA 会看到这段描述（看不到图片本身）', value: p.desc, multiline: true }], '分享');
        if (!v) return;
        desc = (v[0] ?? '').trim() || p.desc;
        if (desc !== p.asset.name) await updateImage(p.asset.id, { name: desc.slice(0, 60) });
      }
      openShare(phone, { source: 'photo', title: '照片', desc });
    };
    const el = h(
      'div',
      { class: 'sp-app-screen' },
      nav(phone, p.where),
      h(
        'div',
        { class: 'sp-app-body sp-form' },
        big,
        h('div', { class: 'sp-fav-meta' }, h('span', null, `${p.from} · ${p.where}`), p.at !== undefined ? h('time', null, chatTimeLabel(p.at, now)) : null),
        descEl,
        h('button', { class: 'sp-btn-primary', onclick: () => void share() }, '分享给…'),
        h('button', { class: 'sp-btn-plain', onclick: () => void phone.app.addFav({ kind: 'photo', title: `${p.from}的照片`, desc: p.desc, from: p.from, ...(p.asset ? { image: p.asset.id, ref: p.asset.id } : { ref: p.key }) }).then(r => phone.toast(r.ok ? '已收藏' : r.reason)) }, '收藏'),
        p.open ? h('button', { class: 'sp-btn-plain', onclick: () => p.open!() }, '查看原处') : null,
        p.asset
          ? h(
              'button',
              {
                class: 'sp-cell sp-danger',
                onclick: async () => {
                  if (!(await ask('从相册删除这张照片？（素材库里也会删除）'))) return;
                  await deleteImage(p.asset!.id);
                  back();
                },
              },
              '删除照片',
            )
          : null,
      ),
    );
    return { el };
  };
}

// ---------- 搜索 ----------

export function searchApp(phone: Phone): View {
  const pane = phone.creating;
  const input = h('input', { class: 'sp-shop-search-in', placeholder: '搜索联系人、聊天、动态、商品、信件、通话、备忘录…', 'aria-label': '搜索' }) as HTMLInputElement;
  const body = h('div', { class: 'sp-app-body sp-srch' });
  const el = h('div', { class: 'sp-app-screen' }, nav(phone, appTitle('search')), h('div', { class: 'sp-srch-bar' }, h('div', { class: 'sp-shop-search' }, icon('search', 16), input)), body);
  let timer: ReturnType<typeof setTimeout> | undefined;
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => void render(), 200);
  });
  const group = (title: string, rows: HTMLElement[]) => (rows.length ? h('section', { class: 'sp-srch-group' }, h('div', { class: 'sp-section-title' }, `${title}（${rows.length}）`), h('div', { class: 'sp-set-group' }, rows.slice(0, 20))) : null);
  const row = (title: string, sub: (Node | string)[], run: () => void, glyph: Parameters<typeof icon>[0]) => h('button', { class: 'sp-srch-row', onclick: run }, h('span', { class: 'sp-srch-ic' }, icon(glyph, 16)), h('span', { class: 'sp-srch-main' }, h('b', null, title), h('small', null, ...sub)));
  const render = async () => {
    const q = input.value.trim();
    const a = phone.app.state as Archive | null;
    if (!q || !a) return body.replaceChildren(h('div', { class: 'sp-empty' }, q ? '先在酒馆里打开一个聊天' : '输入关键词，一次搜索这个聊天里手机上的所有内容'));
    const chat = phone.app.chat();
    const has = (t: string | undefined) => !!t && t.toLowerCase().includes(q.toLowerCase());
    const who = (id: string) => (id === 'user' ? '我' : displayName(a, id));
    const people = Object.values(a.people).filter(p => has(p.name) || p.aliases.some(has) || has(a.contacts[p.id]?.remark) || has(p.summary));
    const msgs = a.events.filter(e => (e.type === 'dm.send' || e.type === 'group.send') && isEventEffective(a, e, chat) && !idSet(a.deletedEvents).has(e.id) && (has(String(e.payload.text ?? '')) || has((e.payload.share as { desc?: string } | undefined)?.desc))).reverse();
    const moments = momentStates(a, chat).filter(m => has(m.text) || has(m.image) || m.comments.some(c => has(c.text)));
    const sq = squareState(a, chat);
    const posts = [...sq.posts.values()].filter(p => has(p.text) || has(p.trans)).reverse();
    const shop = shopState(a, chat);
    const items = [...shop.items.values()].filter(i => has(i.name) || has(i.desc));
    const orders = shop.orders.filter(o => o.lines.some(l => has(l.name)));
    const cal = calendarItems(a, chat).filter(c => has(c.title) || has(c.note) || has(c.place));
    const notes = (a.notes ?? []).filter(n => has(n.title) || has(n.text));
    const favs = (a.favs ?? []).filter(f => has(f.title) || has(f.desc));
    const mails = mailState(a, chat).mails.filter(m => has(m.subject) || has(m.body) || has(m.translation) || has(m.ext?.name) || has(m.ext?.addr));
    const calls = callState(a, chat).calls.filter(c => c.lines.some(l => has(l.text)) || has(c.voicemail?.text) || has(c.summary));
    const books = (await listBooks().catch(() => [])).filter(b => has(b.title) || has(b.author));
    const groups = nn(
      group('联系人', people.map(p => row(a.contacts[p.id]?.remark || p.name, mark(p.summary, q), () => phone.personViewFactory && pane.push(phone.personViewFactory(p.id)), 'person'))),
      group(
        '聊天记录',
        msgs.map(e => {
          const key = e.payload.group ? String(e.payload.group) : e.actor === 'user' ? String(e.payload.to) : e.actor;
          const text = String(e.payload.text ?? '') + ((e.payload.share as { desc?: string } | undefined)?.desc ?? '');
          return row(`${who(e.actor)}${e.payload.group ? '（群聊）' : ''}`, mark(text, q), () => openConversation(phone, key, !!e.payload.group), 'chat');
        }),
      ),
      group('朋友圈', moments.map(m => row(who(m.actor), mark(`${m.text} ${m.image ?? ''}`, q), () => openMoments(phone), 'moments'))),
      group('广场', posts.map(p => row(p.author === 'user' ? '我' : (sq.accounts.get(p.author)?.name ?? ''), mark(`${p.text} ${p.trans ?? ''}`, q), () => pane.push(postView(p.id)), 'square'))),
      group('商品', items.map(i => row(i.name, mark(i.desc || i.shop, q), () => pane.push(itemView(i.id)), 'bag'))),
      group('订单', orders.map(o => row(o.lines.map(l => l.name).join('、'), [o.to === 'user' ? '自己买的' : `送给 ${who(o.to)}`], () => pane.push(orderView(o.id)), 'box'))),
      group('日程', cal.map(c => row(c.title, [c.date, c.place ? ` @${c.place}` : ''], () => pane.push(calendarView), 'calendar'))),
      group('备忘录', notes.map(n => row(n.title || '无标题', mark(n.text, q), () => pane.push(noteEditor(n.id)), 'note'))),
      group('收藏', favs.map(f => row(f.title, mark(f.desc, q), () => pane.push(favView(f.id)), 'star'))),
      group('信件', mails.map(m => row(m.subject || '（无主题）', [`${mailPartyName(m, 'from', who, '我')} → ${mailPartyName(m, 'to', who, '我')}：`, ...mark(m.translation ?? m.body, q)], () => pane.push(mailReadView(m.id)), 'mail'))),
      group('通话', calls.map(c => row(who(c.with), mark([c.summary, c.voicemail?.text, ...c.lines.map(l => l.text)].filter(Boolean).join(' / '), q), () => pane.push(callDetailView(c.id)), 'phone'))),
      group('书架', books.map(b => row(b.title, [b.author || `${b.chapters.length} 章`], () => pane.push(bookView(b.id)), 'book'))),
    );
    body.replaceChildren(...(groups.length ? groups : [h('div', { class: 'sp-empty' }, `没有找到「${q}」`)]));
  };
  void render();
  setTimeout(() => input.focus(), 0);
  return { el, update: () => void render() };
}
