import { setShopBase } from './core/shop.ts';
import { nameForms } from './core/lore-slice.ts';
import { VERSION } from './version.ts';
import { savePrev } from './ui/prev-store.ts';
import { logError } from './core/genlog.ts';
import { setClimateText } from './core/climate.ts';
import { listTracks, onMusic, player } from './ui/music-store.ts';
import { playChime } from './ui/ringtone.ts';
import { chimeAllowed } from './core/audio-focus.ts';
import { clockSheet } from './ui/time-views.ts';
import { PhoneApp } from './app.ts';
import { myNames, setUserNames, totalUnread } from './core/views.ts';
import { atMe } from './core/group-extra.ts';
import * as host from './host/st.ts';
import { DEFAULT_SETTINGS, type Settings } from './settings.ts';
import { installCallWatcher } from './ui/calls-app.ts';
import { installMusic } from './ui/music-app.ts';
import { setExtraBans, setPersonLoreSource } from './core/style.ts';
import { onMemoryChange } from './host/memory.ts';
import { closeNotices, toggleNotices } from './ui/notice-center.ts';
import { closeControls, toggleControls } from './ui/control-center.ts';
import { appMeta, appRoot, appTitle, appWorld, homeView, lockView, meViewFactory, openConversation, openFirstPending, openMoments, personView, useHomeSettings } from './ui/apps.ts';
import { pendingNudge, pendingSpots, pendingTotal, quickReplyTarget, updateDoneNote } from './core/collapsed.ts';
import { quickActions } from './core/cover.ts';
import { level } from './core/control-center.ts';
import { DEFAULT_THEME } from './settings.ts';
import { imageUrl } from './ui/assets.ts';
import { setImageLoader } from './ui/dom.ts';
import { richLabel } from './core/wechat.ts';
import { parts, realMinutes, storyNow, timeStr, WEEKDAYS } from './core/clock.ts';
import { upcoming } from './core/calendar.ts';
import type { Archive } from './core/types.ts';
import { formatMoney, groupConvId, groupStates } from './core/social.ts';
import { settingsPage, settingsView } from './ui/settings-view.ts';
import { isEventEffective, newId } from './core/archive.ts';
import { displayName } from './core/views.ts';
import { Phone, type QuickItem } from './ui/phone.ts';
import { renderReceipts, setReceiptRenderer } from './ui/receipts.ts';
import { restoreInline } from './ui/inline-bubbles.ts';

declare global {
  interface Window {
    __stphone?: { destroy(): void };
  }
}

function init(): void {
  window.__stphone?.destroy(); // 重新加载时清理旧实例，避免监听器重复
  const c = host.ctx();
  const settings = host.getSettings<Settings>(DEFAULT_SETTINGS);
  // 0.10 起换成整套主题：旧版的配色整体换新，保留玩家上传的图片和挂饰
  if ((settings.themeRev ?? 0) < 2) {
    const old = settings.theme;
    settings.theme = { ...structuredClone(DEFAULT_THEME), chatBgImage: old.chatBgImage, mineImage: old.mineImage, otherImage: old.otherImage, charm: old.charm, caseEars: old.caseEars, font: old.font };
    settings.themeRev = 2;
    settings.scale = 0;
    settings.pos = null;
    host.saveSettings();
  }
  setImageLoader(imageUrl);
  // 升级前自动备份：版本变了，每个聊天第一次打开时先留一份旧存档
  const prevVersion = settings.lastVersion ?? '0.38 或更早';
  const upgraded = settings.lastVersion !== VERSION;
  if (upgraded) {
    settings.lastVersion = VERSION;
    host.saveSettings();
  }
  setUserNames(() => {
    try {
      const u = host.names().user;
      return u && u !== '我' ? [u] : [];
    } catch {
      return [];
    }
  });
  const app = new PhoneApp(settings);
  app.worldOf = appWorld;
  app.onArchiveLoaded = (key, raw) => {
    if (upgraded) void savePrev(key, raw, prevVersion, VERSION);
  };
  const phone = new Phone(app, settings);
  phone.home = homeView;
  phone.lockView = lockView;
  phone.personViewFactory = personView;
  phone.meViewFactory = meViewFactory;
  phone.appMeta = appMeta;
  useHomeSettings(() => settings.home);
  setExtraBans(settings.bannedWords.split(/[,，、\n]+/));
  setShopBase(settings.shopBase !== false);
  setPersonLoreSource(p => host.personLore(p));
  host.setStoryBrief(!!settings.storyBrief);
  // 小手机自己代码里的出错，记下来给“问题报告”（别的插件的出错不管）
  const me = import.meta.url;
  const onErr = (e: ErrorEvent) => {
    if (e.filename === me || String(e.error?.stack ?? '').includes(me)) logError(`${e.message}`);
  };
  const onRej = (e: PromiseRejectionEvent) => {
    const r = e.reason as Error | undefined;
    if (String(r?.stack ?? '').includes(me)) logError(`未处理的异常：${r?.message ?? String(r)}`);
  };
  window.addEventListener('error', onErr);
  window.addEventListener('unhandledrejection', onRej);
  // 架空世界的气候：从世界书和角色卡里找线索（江南、塞北、沙漠……）
  void host.refreshLoreMemory().then(() => setClimateText(host.loreExcerpt(4000))).catch(() => {});
  const offCalls = installCallWatcher(phone);
  const offMusic = installMusic(phone);
  player.setVolume(level(settings.volume, 0, 100)); // 控制中心里调过的音乐音量
  // 柏宝书等记忆插件更新了：重新读一遍
  const offMem = onMemoryChange(() => void host.refreshLoreMemory().then(() => app.syncMemory()));
  // 状态栏：左边通知中心，右边控制中心（3.8）；打开一边时先关另一边
  const openNotices = () => (closeControls(), toggleNotices(phone, { onControls: () => openControls() }));
  const openControls = () => (closeNotices(), toggleControls(phone, { onNotices: () => openNotices() }));
  phone.onStatusTap = zone => (zone === 'controls' ? openControls() : openNotices());
  if (!settings.datingAsked) {
    // 0.25 起约会 App 默认显示（只改一次，之后按你的设置）
    settings.datingApp = true;
    settings.datingAsked = true;
  }
  phone.appRoot = appRoot;
  phone.openSettings = () => {
    if (phone.locked) phone.unlock();
    phone.openApp('settings', settingsView).popToRoot();
  };
  phone.openAppearance = () => {
    if (phone.locked) phone.unlock();
    const pane = phone.openApp('settings', settingsView);
    pane.popToRoot();
    // 控制条上的“外观”直接进外观页
    phone.openDetail(pane, settingsPage('look'));
  };


  // 日程提醒：剧情时间走过日程的时间点时弹一次横幅（只提醒你自己的日程，打开聊天时已经过去的不提醒）
  let reminded: Set<string> | null = null;
  let remindKey = '';
  const checkReminders = () => {
    const s = app.state;
    if (!s || !app.store) return;
    const now = storyNow(s, app.chat());
    if (now.source === 'real') return;
    const due = upcoming(s, app.chat(), now.minutes - 1440, 1, { real: false })
      .filter(u => u.item.time && (!u.item.owner || u.item.owner === 'user') && u.item.kind !== 'festival')
      .map(u => {
        const [hh, mm] = (u.item.time ?? '0:0').split(':').map(Number);
        return { at: u.minutes + (hh ?? 0) * 60 + (mm ?? 0), item: u.item };
      })
      .filter(x => x.at <= now.minutes && now.minutes - x.at < 240);
    if (!reminded || remindKey !== app.store.chatKey) {
      reminded = new Set(due.map(x => `${x.item.id}@${x.at}`));
      remindKey = app.store.chatKey;
      return;
    }
    for (const x of due) {
      const k = `${x.item.id}@${x.at}`;
      if (reminded.has(k)) continue;
      reminded.add(k);
      if (settings.banners) phone.notify(x.item.title, `${x.item.time}${x.item.place ? ` · ${x.item.place}` : ''} 到时间了`, () => phone.openApp('calendar', appRoot('calendar')!), appTitle('calendar'));
    }
  };

  // 待确认（3.6）：收起时小图标上有黄色标记；变多时（收起着）弹一次横幅，点开直达
  let pendSeen = -1;
  let pendKey = '';
  const checkPending = () => {
    const s = app.state;
    const spots = s ? pendingSpots(s, app.chat()) : [];
    phone.collapsed.pending = spots;
    const key = app.store?.chatKey ?? '';
    const total = pendingTotal(spots);
    // 换聊天、刚打开时不弹（已经在那儿的待确认，标记和锁屏上看得到）
    if (pendSeen < 0 || key !== pendKey) {
      pendSeen = total;
      pendKey = key;
      return;
    }
    const nudge = pendingNudge(pendSeen, spots);
    pendSeen = total;
    if (nudge && !phone.visible) phone.notify(nudge.title, nudge.text, () => openFirstPending(phone), '待确认');
  };
  phone.onPendingOpen = () => openFirstPending(phone);
  // 长按合上的小折叠屏（3.7c）：快捷操作
  phone.quickItems = () => {
    const s = app.state;
    const pending = pendingTotal(phone.collapsed.pending);
    const reply = s ? quickReplyTarget(s, app.chat()) : null;
    const cur = player.current;
    const music = cur ? { playing: player.playing, canToggle: cur.kind === 'file', canNext: player.queue.length > 1 } : null;
    const size = settings.coverSize ?? 'small';
    const glyphs = { pending: 'check', reply: 'chat', music: player.playing ? 'pause' : 'play', next: 'next', controls: 'grid', open: 'unfold', size: 'resize' } as const;
    return quickActions({ pending, reply, music, size }).map((q): QuickItem => {
      const base = { label: q.label, glyph: glyphs[q.id] };
      switch (q.id) {
        case 'pending':
          return { ...base, run: () => openFirstPending(phone) };
        case 'reply':
          return {
            ...base,
            reply: {
              title: reply!.title,
              last: reply!.last,
              send: async text => {
                const r = reply!.group ? await app.groupSend(reply!.key, text, newId('op')) : await app.send(reply!.key, text, newId('op'));
                if (!r.ok) return r.reason;
                void app.markRead(reply!.convId);
                return null;
              },
            },
          };
        case 'music':
          return { ...base, run: () => player.toggle() };
        case 'next':
          return { ...base, run: () => void player.next() };
        case 'controls':
          return {
            ...base,
            run: () => {
              phone.show();
              if (phone.locked) phone.unlock();
              openControls();
            },
          };
        case 'open':
          return { ...base, run: () => phone.show() };
        case 'size':
          return { ...base, run: () => phone.setCoverSize(size === 'large' ? 'small' : 'large') };
      }
    });
  };

  // 新消息横幅：记录已见过的对方消息，只对新出现的弹出
  let seen: Set<string> | null = null;
  let seenKey = '';
  const checkNew = () => {
    const s = app.state;
    if (!s || !app.store) {
      seen = null;
      return;
    }
    const view = app.chat();
    const types = ['dm.send', 'group.send', 'transfer.send', 'redpacket.send', 'pat', 'moment.comment', 'moment.like', 'person.evolve'];
    const incoming = s.events.filter(e => types.includes(e.type) && e.actor !== 'user' && isEventEffective(s, e, view));
    if (!seen || seenKey !== app.store.chatKey) {
      seen = new Set(incoming.map(e => e.id));
      seenKey = app.store.chatKey;
      return;
    }
    const fresh = incoming.filter(e => !seen!.has(e.id));
    for (const e of fresh) seen.add(e.id);
    const groups = groupStates(s, view);
    // 朋友圈只提醒别人对“我的动态”的回应
    const myPosts = new Set(s.events.filter(e => e.type === 'moment.post' && e.actor === 'user').map(e => e.id));
    const show = fresh.filter(e => {
      if (e.type === 'person.evolve') return true;
      if (e.type.startsWith('moment.')) return myPosts.has(String(e.payload.post)) && !phone.isConvOpen('moments');
      if (e.type === 'pat' && e.payload.target !== 'user') return false;
      const key = e.payload.group ? String(e.payload.group) : e.actor;
      // 4.3：群开了免打扰不弹横幅，有人 @ 我除外
      if (e.payload.group && s.convs[groupConvId(key)]?.muted && !(e.type === 'group.send' && atMe(String(e.payload.text ?? ''), myNames(s, key)))) return false;
      return !s.contacts[e.actor]?.muted && !phone.isConvOpen(key);
    });
    const last = show.at(-1);
    if (!settings.banners || !last) return;
    const more = show.length > 1 ? `（共 ${show.length} 条新通知）` : '';
    if (last.type === 'person.evolve') {
      const pid = String(last.payload.person);
      phone.notify(displayName(s, pid), `人设有了变化：${String(last.payload.basis ?? '')}`, () => phone.openApp('messages', appRoot('messages')!).push(personView(pid)), '通讯录');
      return;
    }
    if (last.type.startsWith('moment.')) {
      const text = last.type === 'moment.like' ? '赞了你的动态' : `评论：${String(last.payload.text ?? '')}`;
      phone.notify(displayName(s, last.actor), text + more, () => openMoments(phone), '朋友圈');
      return;
    }
    const isGroup = !!last.payload.group;
    const body =
      last.type === 'transfer.send'
        ? `[转账] ${formatMoney(Number(last.payload.amount))}`
        : last.type === 'redpacket.send'
          ? `[红包] ${String(last.payload.note ?? '')}`
          : last.type === 'pat'
            ? '拍了拍你'
            : richLabel(last.payload, false);
    const title = isGroup ? (groups.get(String(last.payload.group))?.name ?? '群聊') : displayName(s, last.actor);
    const text = isGroup ? `${displayName(s, last.actor)}：${body}` : body;
    phone.notify(title, text + more, () => openConversation(phone, isGroup ? String(last.payload.group) : last.actor, isGroup), appTitle('messages'));
  };

  const ev = c.eventSource;
  const T = c.eventTypes;
  const offs: (() => void)[] = [];
  const on = (name: string | undefined, fn: (...args: any[]) => unknown) => {
    if (!name) return;
    ev.on(name, fn);
    offs.push(() => ev.removeListener(name, fn));
  };

  let receiptTimer: ReturnType<typeof setTimeout> | undefined;
  let inlineTimer: ReturnType<typeof setTimeout> | undefined;
  const receipts = () => {
    const run = () => {
      try {
        renderReceipts(app, settings.receipts, settings.receiptAlign, { mode: settings.inlineBubbles ?? 'auto', formats: settings.chatFormats ?? [] });
      } catch (e) {
        console.error('[stphone] 回执渲染失败', e);
      }
    };
    clearTimeout(receiptTimer);
    receiptTimer = setTimeout(run, 50);
    // 正文刚画出来时别的气泡脚本可能还没跑完：过一会儿再看一次（同样的内容不会重画）
    clearTimeout(inlineTimer);
    inlineTimer = setTimeout(run, 900);
  };
  setReceiptRenderer(receipts);

  let lastStatus = app.status;
  let lastDayHint = 0;
  // 人物分享 / 收藏歌时要知道你音乐里有哪些歌
  let catAt = 0;
  const loadCatalog = () => {
    if (Date.now() - catAt < 5000) return;
    catAt = Date.now();
    void listTracks().then(ts => (app.shareCat = { ...app.shareCat, music: ts.map(t => ({ id: t.id, title: t.title, ...(t.artist ? { artist: t.artist } : {}) })) })).catch(() => {});
  };
  loadCatalog();
  const offCatalog = onMusic(loadCatalog);
  // 合上的小折叠屏（3.7）：外屏显示正在放的歌、剧情时间（和锁屏一样）
  // 背面副屏（4b.3）：暂停 / 接着放、下一首
  // 提示音（4b.4）：开了才响；勿扰、静音不响；响的时候音乐短暂调小
  let lastChime = 0;
  phone.onChime = appName => {
    const now = Date.now();
    if (!chimeAllowed(phone.settings, appName, lastChime, now)) return;
    lastChime = now;
    player.duck();
    playChime();
  };
  phone.musicCtl = {
    toggle: () => player.toggle(),
    next: () => void player.next(),
    can: () => ({ canToggle: player.current?.kind === 'file', canNext: player.queue.length > 1 }),
  };
  const offCover = onMusic(() => phone.setCoverMusic(player.current ? { title: player.current.title, artist: player.current.artist, playing: player.playing } : null));
  phone.coverClock = () => {
    const s = app.state;
    const t = s ? storyNow(s as Archive, app.chat()) : null;
    const p = parts(t ? t.minutes : realMinutes());
    return { time: timeStr(p), date: t?.label || `${p.m}月${p.d}日 ${WEEKDAYS[p.wd]}` };
  };
  const syncTime = () => {
    const s = app.state;
    const t = s ? storyNow(s as Archive, app.chat()) : null;
    phone.setTime(timeStr(parts(t ? t.minutes : realMinutes())));
  };
  const clockTimer = setInterval(() => {
    syncTime();
    // 没有剧情时间时按现实时间算 24 小时：隔一阵看一次有没有该退回的红包转账（4.4）
    void app.sweepMoney();
    void app.sweepLottery();
    void app.sweepSlips();
    void app.sweepWall();
  }, 30_000);
  app.onChange(() => {
    syncTime();
    phone.update();
    checkNew();
    checkReminders();
    if (app.state) host.setLoreNames(Object.values(app.state.people).map(p => nameForms(p.name, p.aliases)));
    void app.checkLater();
    void app.sweepMoney();
    void app.sweepLottery();
    void app.sweepSlips();
    void app.sweepWall();
    if (app.dayHint && app.dayHint.at !== lastDayHint) {
      lastDayHint = app.dayHint.at;
      const s0 = app.state;
      const next = s0 ? (Math.floor(storyNow(s0 as Archive, app.chat()).minutes / 1440) + 1) * 1440 + 8 * 60 : undefined;
      phone.notify('剧情时间', app.dayHint.text, () => void clockSheet(phone, next), appTitle('calendar'));
    }
    app.maybeAutoMemo();
    const s = app.state;
    checkPending();
    phone.refreshLauncher(s ? totalUnread(s, app.chat()) : 0);
    receipts();
    if (app.status !== lastStatus) {
      const wasBusy = lastStatus?.kind === 'busy';
      lastStatus = app.status;
      // 正在从正文更新：一直显示到有结果（打开手机时还没好也看得到，见 phone.show）
      if (app.status.kind === 'busy' && phone.visible) phone.toast(app.status.text, 120_000);
      if (app.status.kind === 'idle' && wasBusy) phone.hideToast();
      if (app.status.kind === 'info' && phone.visible) phone.toast(app.status.text, 3200);
      // 收起着（3.6b）：更新好了、有新东西时弹一次横幅（没新东西不打扰）；摆件的锁屏上跟着显示“正在更新”
      const done = app.status.kind === 'info' ? updateDoneNote(app.status.text) : null;
      if (done && !phone.visible && settings.banners && !phone.outerBannerOn) phone.notify(done.title, done.text, () => {}, done.app);
      if (phone.decor) phone.lock();
      if (app.status.kind === 'error') {
        if (phone.visible) phone.toast(app.status.text, 4000);
        else (globalThis as any).toastr?.warning?.(app.status.text, 'SillyPhone Duo');
      }
    }
  });

  on(T.CHAT_CHANGED, () => {
    setClimateText('');
    void host.refreshLoreMemory().then(() => setClimateText(host.loreExcerpt(4000))).catch(() => {});
    app.loadChat();
    phone.rebuild(false);
    receipts();
  });
  on(T.GENERATION_STARTED, (type: string, opts: unknown, dryRun: boolean) => app.onGenerationStarted(type, opts, dryRun));
  on(T.MESSAGE_RECEIVED, (index: number, type: string) => void app.onMessageReceived(Number(index), type));
  for (const name of [T.CHARACTER_MESSAGE_RENDERED, T.USER_MESSAGE_RENDERED, T.MESSAGE_SWIPED, T.MESSAGE_UPDATED, T.MESSAGE_EDITED, T.MESSAGE_DELETED, T.MORE_MESSAGES_LOADED]) {
    on(name, () => {
      phone.update();
      receipts();
    });
  }

  // 魔杖菜单入口
  const menu = document.getElementById('extensionsMenu');
  const menuItem = document.createElement('div');
  menuItem.className = 'list-group-item flex-container flexGap5 interactable';
  menuItem.tabIndex = 0;
  menuItem.textContent = 'SillyPhone Duo 小手机';
  menuItem.title = '打开/收起 SillyPhone Duo（Alt+P）';
  menuItem.addEventListener('click', () => phone.toggle());
  menu?.append(menuItem);

  // 斜杠命令：/phone show|hide|toggle|reset
  try {
    c.SlashCommandParser.addCommandObject(
      c.SlashCommand.fromProps({
        name: 'phone',
        helpString: 'SillyPhone Duo（特蕾莎小手机）：show 打开，hide 收起，toggle 切换，reset 复位位置',
        unnamedArgumentList: [c.SlashCommandArgument.fromProps({ description: 'show / hide / toggle / reset', typeList: [c.ARGUMENT_TYPE.STRING], isRequired: false })],
        callback: (_args: unknown, value: unknown) => {
          const v = String(value ?? 'toggle').trim();
          if (v === 'show') phone.show();
          else if (v === 'hide') phone.hide();
          else if (v === 'reset') {
            phone.resetPosition();
            phone.show();
          } else phone.toggle();
          return '';
        },
      }),
    );
  } catch (e) {
    console.warn('[stphone] 斜杠命令注册失败', e);
  }

  app.loadChat();
  checkPending();
  if (settings.visible) phone.show();
  else if (settings.idle === 'decor') phone.hide();
  else phone.refreshLauncher(app.state ? totalUnread(app.state, app.chat()) : 0);
  receipts();

  window.__stphone = {
    destroy() {
      clearInterval(clockTimer);
      for (const off of offs) off();
      offCalls();
      offMusic();
      offCatalog();
      offCover();
      window.removeEventListener('error', onErr);
      window.removeEventListener('unhandledrejection', onRej);
      offMem();
      menuItem.remove();
      phone.destroy();
      document.querySelectorAll('.stphone-receipt-host').forEach(n => n.remove());
      document.querySelectorAll('#chat .mes_text').forEach(n => restoreInline(n));
    },
  };
  console.info('[stphone] SillyPhone Duo 已加载');
}

const start = () => {
  try {
    init();
  } catch (e) {
    console.error('[stphone] 初始化失败', e);
  }
};
const jq = (globalThis as any).jQuery;
if (typeof jq === 'function') jq(start);
else if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
else start();
