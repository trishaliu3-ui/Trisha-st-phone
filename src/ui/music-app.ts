import { ask } from './confirm.ts';
import { appTitle } from './apps.ts';
/** 音乐 App：本地音频 + 平台链接，同步歌词，分享歌和歌词给 TA，一起听 */
import { describeFeel, lineAt, parseLyrics, songShareDesc } from '../core/music.ts';
import { bandLevels, coverScale, fxMode, kickOf, lineProgress, loopLevels, pulseOf, smooth, type FxMode } from '../core/music-fx.ts';
import { displayName } from '../core/views.ts';
import { imageUrl } from './assets.ts';
import { avatarColor, h, icon } from './dom.ts';
import { chooseImage } from './library.ts';
import { WIDE, type Phone, type View, type ViewFactory } from './phone.ts';
import { nav, nn } from './social-views.ts';
import { openShare, pickPerson, popMenu } from './chat-view.ts';
import { split } from './split.ts';
import { addLink, deleteTrack, fmtTime, getTrack, importFiles, listTracks, onMusic, pickAudioFiles, pickLyricFile, player, restoreTrack, saveTrack, trackBlob, type Track } from './music-store.ts';
import { sheet } from './social-views.ts';

type Tab = 'all' | 'fav' | 'recent';

function coverEl(t: Track | null, size: number): HTMLElement {
  const el = h('div', { class: 'sp-mu-cover', style: { width: `${size}px`, height: `${size}px`, background: `linear-gradient(145deg, ${avatarColor(t?.title ?? '')}, ${avatarColor(t?.artist || 'x')})` } }, t?.cover ? null : icon('music', Math.round(size * 0.38)));
  if (t?.cover) void imageUrl(t.cover).then(u => u && (el.style.backgroundImage = `url("${u}")`));
  return el;
}

/** 一起听 / 分享时用到：正在放的歌给 TA 的文字 */
function shareOf(t: Track, lines: string[] = [], together = false) {
  return { source: 'music', title: `${together ? '一起听：' : ''}《${t.title}》${t.artist ? ` - ${t.artist}` : ''}`, desc: songShareDesc(t, lines), author: t.artist, ref: t.id };
}

/** 一起听：换歌时告诉 TA（发一张“正在一起听”的卡片），由 index 在启动时接上 */
export function installMusic(phone: Phone): () => void {
  player.onTrackStart = t => {
    if (player.together && phone.app.state?.people[player.together]) void phone.app.sendShare({ dm: player.together }, shareOf(t, [], true));
  };
  return () => player.stop();
}

export function musicApp(phone: Phone): View {
  const pane = phone.creating;
  const wide = pane.width >= WIDE;
  let tab: Tab = 'all';
  let q = '';
  const side = wide ? split(phone, pane, () => h('div', { class: 'sp-empty' }, '选一首歌')) : null;
  const openPlayer = () => (side ? side.open(playerView, { replace: true }) : void pane.push(playerView));
  const addBtn = h('button', { class: 'sp-nav-btn', 'aria-label': '添加音乐', title: '添加音乐' }, icon('plus'));
  addBtn.onclick = () =>
    popMenu(phone, pane, addBtn, [
      {
        label: '上传音频（可带 .lrc 歌词）',
        glyph: 'import',
        run: async () => {
          const files = await pickAudioFiles();
          if (!files.length) return;
          const r = await importFiles(files);
          phone.toast(`${r.added.length ? `加了 ${r.added.length} 首` : '没有加进来'}${r.failed.length ? `；${r.failed.join('、')}` : ''}`, 3200);
          void render();
        },
      },
      {
        label: '添加平台链接',
        glyph: 'link',
        run: async () => {
          const v = await sheet(phone, '添加平台链接', [{ label: '链接', placeholder: '网易云、QQ 音乐、Spotify、B 站、YouTube 的歌曲链接' }, { label: '歌名', placeholder: '链接里读不到歌名，手动写一下' }, { label: '歌手', placeholder: '可选' }], '添加');
          if (!v) return;
          const r = await addLink(v[0]!, v[1]!, v[2]!);
          if (typeof r === 'string') return phone.toast(r);
          phone.toast(r.embed ? `已添加（${r.platform}，可以在这里播放）` : `已添加（${r.platform} 只能跳转过去听）`);
          void render();
        },
      },
    ]);
  const search = h('input', { class: 'sp-shop-search-in', placeholder: '搜歌名、歌手、歌词', oninput: () => ((q = search.value.trim()), void render()) }) as HTMLInputElement;
  const seg = h('div', { class: 'sp-sq-seg sp-cal-seg' });
  const body = h('div', { class: 'sp-app-body sp-mu' });
  const mini = h('button', { class: 'sp-mu-mini sp-hidden', onclick: openPlayer });
  const master = h('div', { class: 'sp-master sp-mu-master' }, nav(phone, appTitle('music'), addBtn), h('div', { class: 'sp-srch-bar' }, h('div', { class: 'sp-shop-search' }, icon('search', 16), search)), seg, body, mini);
  const el = h('div', { class: `sp-app-screen${wide ? ' sp-two-col' : ''}` }, master, side?.el ?? null);
  const renderMini = () => {
    const t = player.current;
    mini.classList.toggle('sp-hidden', !t);
    if (!t) return;
    mini.replaceChildren(
      ...nn(
      coverEl(t, 36),
      h('span', { class: 'sp-mu-mini-t' }, h('b', null, t.title), h('small', null, player.together && phone.app.state ? `和 ${displayName(phone.app.state, player.together)} 一起听` : t.artist || t.platform || '')),
      t.kind === 'file' ? h('span', { class: 'sp-mu-mini-btn', role: 'button', 'aria-label': player.audio.paused ? '播放' : '暂停', onclick: (e: Event) => (e.stopPropagation(), player.toggle()) }, icon(player.audio.paused ? 'play' : 'pause', 18)) : null,
      h('span', { class: 'sp-mu-mini-btn', role: 'button', 'aria-label': '下一首', onclick: (e: Event) => (e.stopPropagation(), void player.next()) }, icon('next', 18)),
      ),
    );
  };
  const render = async () => {
    const all = await listTracks();
    seg.replaceChildren(
      ...(['all', 'fav', 'recent'] as Tab[]).map(k => h('button', { class: tab === k ? 'sp-on' : '', onclick: () => ((tab = k), void render()) }, k === 'all' ? `全部 · ${all.length}` : k === 'fav' ? '喜欢' : '最近播放')),
    );
    const low = q.toLowerCase();
    let list = all.filter(t => !low || `${t.title} ${t.artist} ${t.album} ${t.lyrics}`.toLowerCase().includes(low));
    if (tab === 'fav') list = list.filter(t => t.fav);
    if (tab === 'recent') list = list.filter(t => t.played).sort((a, b) => b.played - a.played).slice(0, 30);
    const ids = list.map(t => t.id);
    body.replaceChildren(
      list.length
        ? h(
            'ul',
            { class: 'sp-mu-list' },
            list.map(t =>
              h(
                'li',
                null,
                h(
                  'button',
                  {
                    class: `sp-mu-row${player.current?.id === t.id ? ' sp-on' : ''}`,
                    onclick: async () => {
                      const err = await player.play(t.id, ids);
                      if (err) phone.toast(err);
                      openPlayer();
                    },
                  },
                  coverEl(t, 42),
                  h('span', { class: 'sp-mu-row-t' }, h('b', null, t.title), h('small', null, [t.artist || '未知歌手', t.kind === 'link' ? t.platform : t.duration ? fmtTime(t.duration) : '', t.lyrics ? '有歌词' : ''].filter(Boolean).join(' · '))),
                  player.current?.id === t.id ? icon('headphones', 16) : null,
                ),
              ),
            ),
          )
        : h('div', { class: 'sp-empty' }, all.length ? '没有符合的歌' : '还没有歌。点右上角“+”上传音频（同名的 .lrc 一起选上会自动配歌词），或者添加平台链接。'),
    );
    renderMini();
  };
  void render();
  const off = onMusic(() => {
    renderMini();
    body.querySelectorAll('.sp-mu-row').forEach(b => b.classList.remove('sp-on'));
  });
  return {
    el,
    update: () => {
      renderMini();
      side?.update();
    },
    destroy: () => {
      off();
      side?.destroy();
    },
    ...(side ? { showDetail: (f: ViewFactory) => side.open(f) } : {}),
  };
}

// ---------- 播放页 ----------

const BARS = 16;

/** 特效全开还是静止：设置里的“减少动效”或者系统的减少动态效果 */
export function musicFxMode(phone: Phone): FxMode {
  return fxMode({ lessMotion: phone.settings.lessMotion === true, systemReduce: !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches });
}

function playerView(phone: Phone): View {
  const app = phone.app;
  const body = h('div', { class: 'sp-app-body sp-mu-player' });
  const editBtn = h('button', { class: 'sp-nav-btn', 'aria-label': '编辑歌曲', title: '编辑歌名、封面、歌词' }, icon('edit'));
  const el = h('div', { class: 'sp-app-screen' }, nav(phone, '正在播放', editBtn), body);
  let selecting = false;
  const picked = new Set<number>();
  let lastLine = -2;
  let lastId = '';
  const head = h('div', { class: 'sp-mu-head' });
  const embed = h('div', { class: 'sp-mu-embed' });
  const seek = h('input', { type: 'range', class: 'sp-mu-seek', min: 0, max: 1000, value: 0 }) as HTMLInputElement;
  const tNow = h('span');
  const tAll = h('span');
  const ctrls = h('div', { class: 'sp-mu-ctrls' });
  const lyr = h('div', { class: 'sp-mu-lyrics' });
  const acts = h('div', { class: 'sp-mu-acts' });
  // 律动条：导入的文件跟着真实频谱跳，链接的歌按节奏循环
  const bars = Array.from({ length: BARS }, () => h('i'));
  const viz = h('div', { class: 'sp-mu-viz', 'aria-hidden': 'true' }, ...bars);
  let levels: number[] = new Array(BARS).fill(0);
  let raf = 0;
  let alive = true;
  let bassAvg = NaN;
  let lyrKey = '';
  let lyrLines: { t: number }[] = [];
  const linesOf = (t: Track) => (lyrKey === `${t.id}\n${t.lyrics}` ? lyrLines : ((lyrKey = `${t.id}\n${t.lyrics}`), (lyrLines = parseLyrics(t.lyrics).lines)));
  const frame = () => {
    raf = 0;
    if (!alive || !el.isConnected) return;
    const t = player.current;
    const mode = musicFxMode(phone);
    const moving = !!t && player.playing && mode === 'full' && phone.visible;
    viz.dataset.state = !t ? 'off' : moving ? 'live' : 'rest';
    if (!t || !moving) {
      levels = levels.map(() => 0);
      bassAvg = NaN;
      bars.forEach(b => (b.style.transform = ''));
      head.style.removeProperty('--sp-mu-pulse');
      return;
    }
    const spec = t.kind === 'file' ? player.spectrum() : null;
    viz.dataset.src = spec ? 'real' : 'loop';
    const next = spec ? bandLevels(spec, BARS) : loopLevels(performance.now() / 1000, t.feel?.bpm, BARS, t.id);
    levels = smooth(levels, next);
    bars.forEach((b, i) => (b.style.transform = `scaleY(${(0.08 + levels[i]! * 0.92).toFixed(3)})`));
    const k = kickOf(pulseOf(next), bassAvg);
    bassAvg = k.avg;
    head.style.setProperty('--sp-mu-pulse', coverScale(spec ? k.kick : pulseOf(levels) * 0.6, mode).toFixed(4));
    // 歌词这一句唱到哪：亮起的部分从左往右走
    if (lyr.dataset.synced === 'true' && t.kind === 'file') {
      const on = lyr.querySelector<HTMLElement>('.sp-mu-line.sp-on');
      if (on) on.style.setProperty('--sp-lp', `${Math.round(lineProgress(linesOf(t), Number(on.dataset.i), player.audio.currentTime) * 100)}%`);
    }
    raf = requestAnimationFrame(frame);
  };
  const kick = () => {
    const t = player.current;
    if (t?.kind === 'file' && player.playing && musicFxMode(phone) === 'full') void player.enableFx();
    if (!raf && alive) raf = requestAnimationFrame(frame);
  };
  let dragging = false;
  seek.addEventListener('input', () => (dragging = true));
  seek.addEventListener('change', () => {
    dragging = false;
    const d = player.audio.duration;
    if (Number.isFinite(d)) player.audio.currentTime = (Number(seek.value) / 1000) * d;
  });
  editBtn.onclick = () => player.current && phone.openDetail(phone.activePane, editView(player.current.id));
  body.append(head, viz, embed, h('div', { class: 'sp-mu-progress' }, seek, h('div', { class: 'sp-mu-times' }, tNow, tAll)), ctrls, acts, lyr);

  const drawLyrics = (t: Track) => {
    const parsed = parseLyrics(t.lyrics);
    lyr.dataset.synced = String(parsed.synced);
    if (!parsed.lines.length) {
      lyr.replaceChildren(h('div', { class: 'sp-empty sp-mu-nolyr' }, '没有歌词。右上角编辑里可以导入 .lrc 文件，或者把歌词粘贴进去（带 [00:12.00] 这样的时间就会跟着唱）。'));
      return;
    }
    lyr.replaceChildren(
      ...parsed.lines.map((l, i) =>
        h(
          'button',
          {
            class: `sp-mu-line${picked.has(i) ? ' sp-picked' : ''}`,
            dataset: { i: String(i) },
            onclick: () => {
              if (selecting) {
                if (picked.has(i)) picked.delete(i);
                else if (picked.size < 8) picked.add(i);
                else phone.toast('一次最多分享 8 句');
                drawActs(t);
                drawLyrics(t);
                return;
              }
              if (parsed.synced && t.kind === 'file' && l.t >= 0) player.audio.currentTime = l.t;
            },
          },
          l.text || '♪',
        ),
      ),
    );
    lastLine = -2;
  };

  const drawActs = (t: Track) => {
    const s = app.state;
    const lines = parseLyrics(t.lyrics).lines;
    acts.replaceChildren(
      ...nn(
        selecting
          ? h('button', { class: 'sp-btn-primary', onclick: () => {
              const chosen = [...picked].sort((a, b) => a - b).map(i => lines[i]?.text ?? '').filter(Boolean);
              if (!chosen.length) return phone.toast('点歌词选几句');
              openShare(phone, shareOf(t, chosen));
              selecting = false;
              picked.clear();
              drawActs(t);
              drawLyrics(t);
            } }, `分享这 ${picked.size} 句`)
          : h('button', { class: 'sp-btn-primary', onclick: () => openShare(phone, shareOf(t)) }, icon('share', 14), ' 分享这首歌'),
        lines.length ? h('button', { class: `sp-btn-plain${selecting ? ' sp-on' : ''}`, onclick: () => ((selecting = !selecting), picked.clear(), drawActs(t), drawLyrics(t)) }, selecting ? '取消' : '选歌词分享') : null,
        s
          ? player.together
            ? h('button', { class: 'sp-btn-plain', onclick: () => ((player.together = null), phone.toast('不一起听了'), drawActs(t)) }, `结束和 ${displayName(s, player.together)} 一起听`)
            : h('button', { class: 'sp-btn-plain', onclick: async () => {
                const people = Object.values(s.people).filter(p => s.contacts[p.id] && !s.contacts[p.id]!.blocked && !p.status).map(p => ({ id: p.id, name: s.contacts[p.id]?.remark || p.name }));
                if (!people.length) return phone.toast('还没有联系人');
                const who = await pickPerson(phone, '和谁一起听？', people);
                if (!who) return;
                player.together = who;
                const r = await app.sendShare({ dm: who }, shareOf(t, [], true), '一起听吗');
                phone.toast(r.ok ? '发给 TA 了：之后换歌都会告诉 TA' : r.reason);
                drawActs(t);
              } }, icon('headphones', 14), ' 一起听')
          : null,
      ),
    );
  };

  const draw = () => {
    const t = player.current;
    if (!t) {
      head.replaceChildren(h('div', { class: 'sp-empty' }, '还没有在放歌'));
      embed.replaceChildren();
      ctrls.replaceChildren();
      acts.replaceChildren();
      lyr.replaceChildren();
      return;
    }
    if (t.id !== lastId) {
      lastId = t.id;
      selecting = false;
      picked.clear();
      const feel = describeFeel(t.feel);
      head.replaceChildren(coverEl(t, 168), h('div', { class: 'sp-mu-title' }, h('b', null, t.title), h('span', null, [t.artist || '未知歌手', t.album].filter(Boolean).join(' · ')), feel ? h('small', null, feel) : null));
      embed.replaceChildren(
        ...(t.kind === 'link'
          ? nn(
              t.embed ? h('iframe', { class: 'sp-mu-iframe', src: t.embed, allow: 'autoplay; encrypted-media', loading: 'lazy', referrerpolicy: 'no-referrer', title: t.title }) : null,
              h('a', { class: 'sp-btn-plain sp-mu-open', href: t.url, target: '_blank', rel: 'noopener' }, `在${t.platform}打开`),
              h('p', { class: 'sp-hint' }, '平台的播放器读不到播放进度，歌词不会跟着滚动。'),
            )
          : []),
      );
      drawLyrics(t);
      drawActs(t);
    }
    const isFile = t.kind === 'file';
    el.classList.toggle('sp-mu-link', !isFile);
    const d = player.audio.duration;
    const cur = player.audio.currentTime;
    if (isFile && !dragging && Number.isFinite(d) && d > 0) seek.value = String(Math.round((cur / d) * 1000));
    tNow.textContent = isFile ? fmtTime(cur) : '';
    tAll.textContent = isFile ? fmtTime(d) : '';
    ctrls.replaceChildren(
      h('button', { class: 'sp-mu-btn sp-mu-mode', 'aria-label': '播放模式', title: player.mode === 'order' ? '顺序播放' : player.mode === 'one' ? '单曲循环' : '随机播放', onclick: () => ((player.mode = player.mode === 'order' ? 'one' : player.mode === 'one' ? 'shuffle' : 'order'), draw(), phone.toast(player.mode === 'order' ? '顺序播放' : player.mode === 'one' ? '单曲循环' : '随机播放')) }, icon(player.mode === 'shuffle' ? 'shuffle' : 'repeat', 18), player.mode === 'one' ? h('i', null, '1') : null),
      h('button', { class: 'sp-mu-btn', 'aria-label': '上一首', onclick: () => void player.prev() }, icon('prev', 24)),
      h('button', { class: 'sp-mu-btn sp-mu-big', 'aria-label': player.audio.paused ? '播放' : '暂停', disabled: !isFile, onclick: () => player.toggle() }, icon(isFile && !player.audio.paused ? 'pause' : 'play', 28)),
      h('button', { class: 'sp-mu-btn', 'aria-label': '下一首', onclick: () => void player.next() }, icon('next', 24)),
      h('button', { class: `sp-mu-btn${t.fav ? ' sp-on' : ''}`, 'aria-label': '喜欢', onclick: async () => { t.fav = !t.fav; await saveTrack(t); await player.refresh(t.id); draw(); } }, icon(t.fav ? 'heart' : 'heart2', 20)),
    );
    // 歌词跟着唱
    if (lyr.dataset.synced === 'true' && isFile) {
      const i = lineAt(parseLyrics(t.lyrics).lines, cur);
      if (i !== lastLine) {
        lastLine = i;
        lyr.querySelectorAll('.sp-mu-line.sp-on').forEach(x => x.classList.remove('sp-on'));
        const line = lyr.querySelector<HTMLElement>(`.sp-mu-line[data-i="${i}"]`);
        if (line) {
          line.classList.add('sp-on');
          if (!selecting) lyr.scrollTo({ top: line.offsetTop - lyr.clientHeight / 2 + line.clientHeight / 2, behavior: 'smooth' });
        }
      }
    }
  };
  draw();
  kick();
  const off = onMusic(() => (draw(), kick()));
  return {
    el,
    update: () => (draw(), kick()),
    destroy: () => {
      alive = false;
      if (raf) cancelAnimationFrame(raf);
      off();
    },
  };
}

// ---------- 编辑歌曲 ----------

function editView(id: string): ViewFactory {
  return (phone: Phone): View => {
    const back = phone.backFn(phone.creating);
    const body = h('div', { class: 'sp-app-body sp-form sp-mu-edit' });
    const title = h('input', { class: 'sp-field', placeholder: '歌名' }) as HTMLInputElement;
    const artist = h('input', { class: 'sp-field', placeholder: '歌手' }) as HTMLInputElement;
    const album = h('input', { class: 'sp-field', placeholder: '专辑（可选）' }) as HTMLInputElement;
    const lyrics = h('textarea', { class: 'sp-field sp-mu-lyr-in', rows: 10, placeholder: '粘贴歌词。带时间的 LRC（[00:12.00]第一句）会跟着唱；不带时间的也能看、能分享。' }) as HTMLTextAreaElement;
    const coverBox = h('div', { class: 'sp-mu-edit-cover' });
    let track: Track | undefined;
    const save = async () => {
      if (!track) return;
      const parsed = parseLyrics(lyrics.value);
      track = { ...track, title: title.value.trim() || track.title, artist: artist.value.trim(), album: album.value.trim(), lyrics: lyrics.value.slice(0, 60000) };
      if (!artist.value.trim() && parsed.artist) track.artist = parsed.artist;
      await saveTrack(track);
      await player.refresh(track.id);
      phone.toast('已保存');
      back();
    };
    const el = h('div', { class: 'sp-app-screen' }, nav(phone, '编辑歌曲', h('button', { class: 'sp-nav-text', onclick: () => void save() }, '保存')), body);
    void getTrack(id).then(t => {
      if (!t) return body.replaceChildren(h('div', { class: 'sp-empty' }, '这首歌不在了'));
      track = t;
      title.value = t.title;
      artist.value = t.artist;
      album.value = t.album;
      lyrics.value = t.lyrics;
      const drawCover = () => coverBox.replaceChildren(coverEl(track!, 72), h('button', { class: 'sp-btn-plain', onclick: async () => { const a = await chooseImage(phone, 'photo', '选封面', track!.cover); if (a === null) return; track = { ...track!, cover: a }; drawCover(); } }, '换封面'));
      drawCover();
      body.replaceChildren(
        ...nn(
        coverBox,
        h('label', { class: 'sp-label' }, '歌名', title),
        h('label', { class: 'sp-label' }, '歌手', artist),
        h('label', { class: 'sp-label' }, '专辑', album),
        h('div', { class: 'sp-label sp-mu-lyr-label' }, '歌词', h('button', { class: 'sp-mini-btn', onclick: async () => { const txt = await pickLyricFile(); if (txt !== null) lyrics.value = txt; } }, '导入 .lrc')),
        lyrics,
        
        t.kind === 'link' ? h('p', { class: 'sp-hint' }, `链接：${t.url}`) : null,
        h('button', { class: 'sp-cell sp-danger', onclick: async () => { if (!(await ask(`删除《${t.title}》？`))) return; if (player.current?.id === t.id) player.stop(); const blob = await trackBlob(t.id).catch(() => undefined); await deleteTrack(t.id); phone.toast('已删除'); let used = false; phone.offerUndo({ label: `删除了《${t.title}》`, at: Date.now(), valid: () => !used, run: async () => { used = true; const ok = await restoreTrack(t, blob); return ok ? { ok } : { ok, reason: '歌单里已经有这首了' }; } }); back(); } }, '删除这首歌'),
        ),
      );
    });
    return { el };
  };
}
