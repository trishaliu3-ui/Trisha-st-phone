import { ask } from './confirm.ts';
import { appTitle } from './apps.ts';
/**
 * 阅读 App：上传 txt / epub 自己看；护眼模式；划线、书签、目录；
 * 选中一段分享给 char，TA 在聊天里点评，书页上能看到 TA 的回应。
 */
import { isEventEffective, idSet } from '../core/archive.ts';
import type { Chapter } from '../core/book.ts';
import type { PhoneEvent, ShareContent } from '../core/types.ts';
import { displayName } from '../core/views.ts';
import { avatarColor, h, icon, switchEl } from './dom.ts';
import type { Phone, View } from './phone.ts';
import { nav } from './social-views.ts';
import { openShare } from './chat-view.ts';
import { deleteBook, getBook, getChapters, importBook, listBooks, pickBookFiles, restoreBook, saveMeta, type BookMeta } from './books.ts';
import { saveSettings } from '../host/st.ts';
import type { ReaderPrefs } from '../settings.ts';

const THEMES: { id: ReaderPrefs['theme']; label: string; bg: string; fg: string }[] = [
  { id: 'white', label: '白', bg: '#ffffff', fg: '#222' },
  { id: 'paper', label: '羊皮纸', bg: '#f5ecd7', fg: '#4a3b2a' },
  { id: 'green', label: '豆沙绿', bg: '#cce8cf', fg: '#24332a' },
  { id: 'gray', label: '浅灰', bg: '#e9e9ec', fg: '#2a2a2e' },
  { id: 'night', label: '夜间', bg: '#16171b', fg: '#9a9aa2' },
];
const FONTS: Record<ReaderPrefs['font'], string> = {
  serif: '"Songti SC", "Noto Serif SC", "Source Han Serif SC", STSong, serif',
  sans: '-apple-system, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif',
  kai: '"Kaiti SC", STKaiti, KaiTi, "LXGW WenKai", serif',
};

function cover(b: BookMeta): HTMLElement {
  const c = avatarColor(b.title);
  return h(
    'div',
    { class: 'sp-rd-cover', style: { background: `linear-gradient(160deg, color-mix(in srgb, ${c} 75%, #fff), ${c})` } },
    h('b', null, b.title),
    b.author ? h('small', null, b.author) : null,
  );
}

function pct(b: BookMeta): string {
  const n = b.chapters.length || 1;
  return `${Math.min(100, Math.round(((b.progress.ch + b.progress.ratio) / n) * 100))}%`;
}

// ---------- 书架 ----------

export function readerApp(phone: Phone): View {
  const pane = phone.creating;
  const body = h('div', { class: 'sp-app-body sp-rd-shelf' });
  let busy = '';
  const doImport = async () => {
    const files = await pickBookFiles();
    if (!files.length) return;
    for (const f of files) {
      busy = `正在导入《${f.name}》…`;
      void render();
      try {
        const m = await importBook(f);
        phone.toast(`已导入《${m.title}》，共 ${m.chapters.length} 章`);
      } catch (e) {
        phone.toast(`导入失败：${(e as Error).message}`, 3500);
      }
    }
    busy = '';
    void render();
  };
  const el = h('div', { class: 'sp-app-screen sp-rd' }, nav(phone, appTitle('reader'), h('button', { class: 'sp-nav-btn', 'aria-label': '导入小说', title: '导入 txt / epub', onclick: () => void doImport() }, icon('plus'))), body);
  const render = async () => {
    const books = await listBooks().catch(() => [] as BookMeta[]);
    body.replaceChildren(
      busy ? h('div', { class: 'sp-sq-loading' }, h('span', { class: 'sp-typing-dots' }, h('i'), h('i'), h('i')), busy) : '',
      books.length
        ? h(
            'div',
            { class: 'sp-rd-grid' },
            books.map(b =>
              h(
                'div',
                { class: 'sp-rd-book' },
                h('button', { class: 'sp-rd-open', onclick: () => pane.push(bookView(b.id)) }, cover(b)),
                h('div', { class: 'sp-rd-name' }, b.title),
                h(
                  'div',
                  { class: 'sp-rd-sub' },
                  h('span', null, b.opened ? `读到 ${pct(b)}` : '未读'),
                  h(
                    'button',
                    {
                      class: 'sp-rd-del',
                      'aria-label': `删除《${b.title}》`,
                      onclick: async () => {
                        if (!(await ask(`从书架删除《${b.title}》？划线和进度也会删除。`))) return;
                        const chapters = await getChapters(b.id).catch(() => null);
                        await deleteBook(b.id);
                        phone.toast('已删除');
                        // 5.3 后悔一次：整本书（目录、进度、划线、正文）放回去
                        if (chapters) {
                          let used = false;
                          phone.offerUndo({ label: `删除了《${b.title}》`, at: Date.now(), valid: () => !used, run: async () => { used = true; const ok = await restoreBook(b, chapters); void render(); return ok ? { ok } : { ok, reason: '书架上已经有这本了' }; } });
                        }
                        void render();
                      },
                    },
                    icon('trash', 13),
                  ),
                ),
              ),
            ),
            h('button', { class: 'sp-rd-book sp-rd-add', onclick: () => void doImport() }, h('div', { class: 'sp-rd-cover' }, icon('plus', 28)), h('div', { class: 'sp-rd-name' }, '导入')),
          )
        : h(
            'div',
            { class: 'sp-rd-empty' },
            icon('book', 42),
            h('p', null, '书架是空的'),
            h('p', { class: 'sp-hint' }, '支持 txt 和 epub。'),
            h('button', { class: 'sp-btn-primary', onclick: () => void doImport() }, '导入小说'),
          ),
    );
  };
  void render();
  return { el, update: () => void render() };
}

// ---------- 阅读页 ----------

interface Note {
  /** 分享出去的片段 */
  excerpt: string;
  /** 分享给了谁 */
  to: string;
  replies: { who: string; text: string }[];
}

/** 当前聊天里，分享过这一章的片段，以及对方之后的回应 */
function sharedNotes(phone: Phone, bookId: string, ch: number): Note[] {
  const a = phone.app.state;
  if (!a) return [];
  const chat = phone.app.chat();
  const msgs = a.events.filter(e => (e.type === 'dm.send' || e.type === 'group.send') && isEventEffective(a, e, chat) && !idSet(a.deletedEvents).has(e.id));
  const convOf = (e: PhoneEvent) => (e.payload.group ? `g:${String(e.payload.group)}` : `d:${e.actor === 'user' ? String(e.payload.to) : e.actor}`);
  const out: Note[] = [];
  msgs.forEach((e, i) => {
    const sh = e.payload.share as ShareContent | undefined;
    if (e.actor !== 'user' || e.payload.kind !== 'share' || sh?.source !== 'book' || !sh.ref?.startsWith(`${bookId}|${ch}|`)) return;
    const conv = convOf(e);
    const replies: Note['replies'] = [];
    for (const m of msgs.slice(i + 1)) {
      if (convOf(m) !== conv) continue;
      if (m.actor === 'user') {
        if (replies.length) break;
        continue;
      }
      replies.push({ who: displayName(a, m.actor), text: String(m.payload.text ?? '') || '[表情 / 图片]' });
      if (replies.length >= 6) break;
    }
    out.push({ excerpt: sh.desc, to: e.payload.group ? '群聊' : displayName(a, String(e.payload.to)), replies });
  });
  return out;
}

export function bookView(bookId: string) {
  return (phone: Phone): View => {
    const pane = phone.creating;
    const back = phone.backFn(pane);
    const pref = phone.settings.reader;
    let meta: BookMeta | undefined;
    let chapters: Chapter[] = [];
    let ch = 0;
    let chrome = false;
    let lastSig = '';
    const page = h('div', { class: 'sp-rd-page' });
    const scroller = h('div', { class: 'sp-rd-scroll' }, page);
    const warm = h('div', { class: 'sp-rd-warm' });
    const titleEl = h('div', { class: 'sp-rd-bar-title' });
    const progressEl = h('span', { class: 'sp-rd-pct' });
    const topBar = h(
      'div',
      { class: 'sp-rd-top' },
      h('button', { class: 'sp-nav-btn', 'aria-label': '返回书架', onclick: () => back() }, icon('back')),
      titleEl,
      h('button', { class: 'sp-nav-btn', 'aria-label': '书签', title: '在这里加书签', onclick: () => void addBookmark() }, icon('star')),
    );
    const bottomBar = h(
      'div',
      { class: 'sp-rd-bottom' },
      h('button', { class: 'sp-rd-tool', onclick: () => tocSheet() }, icon('note', 18), h('span', null, '目录')),
      h('button', { class: 'sp-rd-tool', onclick: () => shareView() }, icon('share', 18), h('span', null, '分享这页')),
      h('button', { class: 'sp-rd-tool', onclick: () => styleSheet() }, icon('palette', 18), h('span', null, '护眼')),
      progressEl,
    );
    const pop = h('div', { class: 'sp-rd-pop sp-hidden' });
    const el = h('div', { class: 'sp-app-screen sp-rd-reader' }, scroller, warm, topBar, bottomBar, pop);

    const applyStyle = () => {
      const t = THEMES.find(x => x.id === pref.theme) ?? THEMES[1]!;
      el.style.setProperty('--rd-bg', t.bg);
      el.style.setProperty('--rd-fg', t.fg);
      el.style.setProperty('--rd-fs', `${pref.fontSize}px`);
      el.style.setProperty('--rd-lh', String(pref.lineHeight));
      el.style.setProperty('--rd-font', FONTS[pref.font]);
      el.dataset.theme = pref.theme;
      warm.style.opacity = String(pref.warm / 100);
    };
    const setChrome = (v: boolean) => {
      chrome = v;
      el.classList.toggle('sp-rd-chrome', v);
    };

    let saveTimer: ReturnType<typeof setTimeout> | undefined;
    const ratio = () => {
      const max = scroller.scrollHeight - scroller.clientHeight;
      return max > 0 ? scroller.scrollTop / max : 0;
    };
    const saveProgress = () => {
      if (!meta) return;
      clearTimeout(saveTimer);
      progressEl.textContent = pct({ ...meta, progress: { ch, ratio: ratio() } });
      saveTimer = setTimeout(() => {
        if (!meta) return;
        meta.progress = { ch, ratio: ratio() };
        meta.opened = Date.now();
        void saveMeta(meta);
      }, 400);
    };
    scroller.addEventListener('scroll', saveProgress, { passive: true });

    /** 段落里标出划线和分享过的片段 */
    const paint = (p: string, marks: { text: string; cls: string; i: number }[]): (Node | string)[] => {
      for (const m of marks) {
        const key = m.text.trim();
        if (!key) continue;
        const first = key.split('\n')[0]!.trim();
        const idx = p.indexOf(first.length > 60 ? first.slice(0, 60) : first);
        if (idx >= 0 && first.length >= 2) {
          const len = Math.min(p.length - idx, first.length);
          return [p.slice(0, idx), h('mark', { class: m.cls, dataset: { i: String(m.i) } }, p.slice(idx, idx + len)), p.slice(idx + len)];
        }
        if (key.includes(p.trim()) && p.trim().length >= 4) return [h('mark', { class: m.cls, dataset: { i: String(m.i) } }, p)];
      }
      return [p];
    };

    const renderChapter = (keepRatio?: number) => {
      const c = chapters[ch];
      if (!meta || !c) return;
      titleEl.textContent = meta.title;
      const notes = sharedNotes(phone, bookId, ch);
      lastSig = JSON.stringify(notes.map(n => n.replies.length));
      const marks = [
        ...notes.map((n, i) => ({ text: n.excerpt, cls: 'sp-rd-shared', i })),
        ...meta.marks.filter(m => m.ch === ch).map((m, i) => ({ text: m.text, cls: 'sp-rd-mark', i: 1000 + i })),
      ];
      const paras = c.text.split(/\n+/).filter(x => x.trim());
      page.replaceChildren(
        h('h2', { class: 'sp-rd-chtitle' }, c.title),
        ...paras.map(p => h('p', null, ...paint(p.trim(), marks))),
        h(
          'div',
          { class: 'sp-rd-chnav' },
          h('button', { disabled: ch === 0, onclick: () => go(ch - 1) }, '上一章'),
          h('span', null, `${ch + 1} / ${chapters.length}`),
          h('button', { disabled: ch >= chapters.length - 1, onclick: () => go(ch + 1) }, '下一章'),
        ),
      );
      for (const m of page.querySelectorAll<HTMLElement>('mark.sp-rd-shared')) {
        const n = notes[Number(m.dataset.i)];
        if (!n) continue;
        m.append(h('sup', { class: 'sp-rd-bubble' }, icon('comment', 11), n.replies.length ? String(n.replies.length) : ''));
        m.addEventListener('click', e => {
          e.stopPropagation();
          showNote(m, n);
        });
      }
      requestAnimationFrame(() => {
        const max = scroller.scrollHeight - scroller.clientHeight;
        scroller.scrollTop = keepRatio !== undefined ? keepRatio * max : 0;
        saveProgress();
      });
    };
    const go = (n: number) => {
      ch = Math.max(0, Math.min(chapters.length - 1, n));
      renderChapter(0);
    };

    const showNote = (anchor: HTMLElement, n: Note) => {
      pop.replaceChildren(
        h('div', { class: 'sp-rd-pop-title' }, `分享给 ${n.to}`),
        n.replies.length ? h('ul', null, n.replies.map(r => h('li', null, h('b', null, r.who), r.text))) : h('div', { class: 'sp-hint' }, '对方还没有回应'),
        h('button', { class: 'sp-btn-small', onclick: () => pop.classList.add('sp-hidden') }, '关闭'),
      );
      pop.classList.remove('sp-hidden');
      const r = anchor.getBoundingClientRect();
      const host = el.getBoundingClientRect();
      pop.style.top = `${Math.min(host.height - 220, r.bottom - host.top + 6)}px`;
    };

    // ---------- 选中文字：分享 / 划线 / 复制 ----------
    const selected = (): string => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || !sel.rangeCount) return '';
      const r = sel.getRangeAt(0);
      if (!page.contains(r.commonAncestorContainer)) return '';
      return sel.toString().trim();
    };
    const share = (text: string) => {
      if (!meta) return;
      const c = chapters[ch]!;
      const sh: ShareContent = { source: 'book', title: `《${meta.title}》${c.title}`, desc: text.slice(0, 1500), ...(meta.author ? { author: meta.author } : {}), ref: `${bookId}|${ch}|${Date.now().toString(36)}` };
      openShare(phone, sh);
    };
    const selBar = h('div', { class: 'sp-rd-selbar sp-hidden' });
    el.append(selBar);
    const onSelect = () => {
      const t = selected();
      if (!t) return selBar.classList.add('sp-hidden');
      const r = window.getSelection()!.getRangeAt(0).getBoundingClientRect();
      const host = el.getBoundingClientRect();
      selBar.style.top = `${Math.max(60, r.top - host.top - 46)}px`;
      selBar.replaceChildren(
        h('button', { onmousedown: (e: Event) => e.preventDefault(), onclick: () => (selBar.classList.add('sp-hidden'), share(t)) }, icon('share', 15), '分享给 TA'),
        h(
          'button',
          {
            onmousedown: (e: Event) => e.preventDefault(),
            onclick: async () => {
              selBar.classList.add('sp-hidden');
              if (!meta) return;
              meta.marks.push({ id: `mk${Date.now().toString(36)}`, ch, text: t.slice(0, 500), at: Date.now() });
              await saveMeta(meta);
              window.getSelection()?.removeAllRanges();
              renderChapter(ratio());
            },
          },
          icon('edit', 15),
          '划线',
        ),
        h('button', { onmousedown: (e: Event) => e.preventDefault(), onclick: () => (selBar.classList.add('sp-hidden'), void phone.app.addFav({ kind: 'book', title: `《${meta?.title ?? ''}》${chapters[ch]?.title ?? ''}`, desc: t.slice(0, 600), ref: bookId }).then(() => phone.toast('已收藏'))) }, icon('star', 15), '收藏'),
        h('button', { onmousedown: (e: Event) => e.preventDefault(), onclick: () => (selBar.classList.add('sp-hidden'), void navigator.clipboard?.writeText(t).then(() => phone.toast('已复制'))) }, icon('copy', 15), '复制'),
      );
      selBar.classList.remove('sp-hidden');
    };
    page.addEventListener('mouseup', () => setTimeout(onSelect, 0));
    page.addEventListener('touchend', () => setTimeout(onSelect, 250));
    // 点中间显示 / 隐藏菜单；点两侧翻页
    scroller.addEventListener('click', e => {
      if (selected() || (e.target as HTMLElement).closest('button, mark.sp-rd-shared')) return;
      pop.classList.add('sp-hidden');
      const r = scroller.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width;
      if (pref.tap && x < 0.28) return scroller.scrollBy({ top: -scroller.clientHeight * 0.9, behavior: 'smooth' });
      if (pref.tap && x > 0.72) return scroller.scrollBy({ top: scroller.clientHeight * 0.9, behavior: 'smooth' });
      setChrome(!chrome);
    });

    // ---------- 目录 / 护眼 / 书签 ----------
    const sheetEl = (title: string, ...content: (Node | null)[]) => {
      const mask = h('div', { class: 'sp-sheet-mask', onclick: (e: Event) => e.target === mask && mask.remove() }, h('div', { class: 'sp-sheet sp-rd-sheet' }, h('div', { class: 'sp-sheet-title' }, title), ...content.filter((x): x is Node => !!x)));
      el.append(mask);
      return mask;
    };
    const tocSheet = () => {
      if (!meta) return;
      const m = meta;
      const list = h(
        'ol',
        { class: 'sp-rd-toc' },
        m.chapters.map((t, i) => h('li', null, h('button', { class: i === ch ? 'sp-on' : '', onclick: () => (mask.remove(), go(i)) }, t))),
      );
      const marks = m.bookmarks.length
        ? h('div', null, h('div', { class: 'sp-section-title' }, '书签'), h('ul', { class: 'sp-rd-toc' }, m.bookmarks.map(b => h('li', null, h('button', { onclick: () => (mask.remove(), (ch = b.ch), renderChapter(b.ratio)) }, `${m.chapters[b.ch] ?? ''} · ${b.label}`)))))
        : null;
      const lines = m.marks.length
        ? h(
            'div',
            null,
            h('div', { class: 'sp-section-title' }, '划线'),
            h(
              'ul',
              { class: 'sp-rd-toc' },
              m.marks.map(k =>
                h(
                  'li',
                  { class: 'sp-rd-markrow' },
                  h('button', { onclick: () => (mask.remove(), go(k.ch)) }, `「${k.text.slice(0, 40)}」`),
                  h('button', { class: 'sp-rd-markdel', 'aria-label': '删除这条划线', onclick: async (e: Event) => { e.stopPropagation(); m.marks = m.marks.filter(x => x !== k); await saveMeta(m); (e.currentTarget as HTMLElement).closest('li')?.remove(); renderChapter(); } }, icon('close', 13)),
                ),
              ),
            ),
          )
        : null;
      const mask = sheetEl(`目录 · ${m.chapters.length} 章`, marks, lines, list);
      requestAnimationFrame(() => list.querySelector('.sp-on')?.scrollIntoView({ block: 'center' }));
    };
    const styleSheet = () => {
      const save = () => (applyStyle(), saveSettings());
      const step = (label: string, get: () => string, dec: () => void, inc: () => void) =>
        h('div', { class: 'sp-rd-row' }, h('span', null, label), h('div', { class: 'sp-shop-step' }, h('button', { onclick: () => (dec(), save(), redraw()) }, '−'), h('span', null, get()), h('button', { onclick: () => (inc(), save(), redraw()) }, '+')));
      const box = h('div', { class: 'sp-rd-style' });
      const redraw = () =>
        box.replaceChildren(
          h('div', { class: 'sp-rd-themes' }, THEMES.map(t => h('button', { class: `sp-rd-theme${pref.theme === t.id ? ' sp-on' : ''}`, style: { background: t.bg, color: t.fg }, onclick: () => ((pref.theme = t.id), save(), redraw()) }, t.label))),
          step('字号', () => String(pref.fontSize), () => (pref.fontSize = Math.max(13, pref.fontSize - 1)), () => (pref.fontSize = Math.min(30, pref.fontSize + 1))),
          step('行距', () => pref.lineHeight.toFixed(1), () => (pref.lineHeight = Math.max(1.3, +(pref.lineHeight - 0.1).toFixed(1))), () => (pref.lineHeight = Math.min(2.8, +(pref.lineHeight + 0.1).toFixed(1)))),
          h(
            'div',
            { class: 'sp-rd-row' },
            h('span', null, '字体'),
            h('div', { class: 'sp-rd-fonts' }, (['serif', 'sans', 'kai'] as const).map(f => h('button', { class: `sp-chip${pref.font === f ? ' sp-on' : ''}`, onclick: () => ((pref.font = f), save(), redraw()) }, f === 'serif' ? '宋体' : f === 'sans' ? '黑体' : '楷体'))),
          ),
          h(
            'div',
            { class: 'sp-rd-row' },
            h('span', null, '暖光护眼'),
            (() => {
              const r = h('input', { type: 'range', min: 0, max: 60, step: 5, value: String(pref.warm) }) as HTMLInputElement;
              r.addEventListener('input', () => ((pref.warm = Number(r.value)), save()));
              return r;
            })(),
          ),
          h('div', { class: 'sp-rd-row' }, h('span', null, '点两侧翻页'), switchEl(pref.tap, v => ((pref.tap = v), save()))),
        );
      redraw();
      sheetEl('阅读设置', box);
    };
    const addBookmark = async () => {
      if (!meta) return;
      const c = chapters[ch]!;
      const at = Math.floor(ratio() * c.text.length);
      meta.bookmarks.unshift({ ch, ratio: ratio(), label: c.text.slice(at, at + 16).replace(/\s+/g, ' '), at: Date.now() });
      meta.bookmarks = meta.bookmarks.slice(0, 50);
      await saveMeta(meta);
      phone.toast('已加书签');
    };
    /** 分享当前屏幕上看到的内容 */
    const shareView = () => {
      const host = scroller.getBoundingClientRect();
      const ps = [...page.querySelectorAll('p')].filter(p => {
        const r = p.getBoundingClientRect();
        return r.bottom > host.top + 40 && r.top < host.bottom - 40;
      });
      let text = '';
      for (const p of ps) {
        if ((text + p.textContent).length > 1500) break;
        text += `${p.textContent}\n`;
      }
      if (!text.trim()) return phone.toast('这一页没有正文');
      share(text.trim());
    };

    const load = async () => {
      meta = await getBook(bookId);
      chapters = await getChapters(bookId);
      if (!meta || !chapters.length) {
        page.replaceChildren(h('div', { class: 'sp-empty' }, '这本书读不出来了，可能被删除了'));
        return;
      }
      ch = Math.min(meta.progress.ch, chapters.length - 1);
      meta.opened = Date.now();
      void saveMeta(meta);
      renderChapter(meta.progress.ratio);
    };
    applyStyle();
    void load();
    return {
      el,
      dark: pref.theme === 'night',
      // 聊天里有了新回应：重画本章的标注
      update: () => {
        if (!meta) return;
        const sig = JSON.stringify(sharedNotes(phone, bookId, ch).map(n => n.replies.length));
        if (sig !== lastSig) renderChapter(ratio());
      },
      destroy: () => clearTimeout(saveTimer),
    };
  };
}
