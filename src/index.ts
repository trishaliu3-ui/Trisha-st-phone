import { PhoneApp } from './app.ts';
import { totalUnread } from './core/views.ts';
import * as host from './host/st.ts';
import { DEFAULT_SETTINGS, type Settings } from './settings.ts';
import { installCallWatcher } from './ui/calls-app.ts';
import { installMusic } from './ui/music-app.ts';
import { appMeta, appRoot, homeView, lockView, meViewFactory, openConversation, openMoments, personView, useHomeSettings } from './ui/apps.ts';
import { DEFAULT_THEME } from './settings.ts';
import { imageUrl } from './ui/assets.ts';
import { setImageLoader } from './ui/dom.ts';
import { richLabel } from './core/wechat.ts';
import { parts, realMinutes, storyNow, timeStr } from './core/clock.ts';
import type { Archive } from './core/types.ts';
import { formatMoney, groupStates } from './core/social.ts';
import { settingsPage, settingsView } from './ui/settings-view.ts';
import { isEventEffective } from './core/archive.ts';
import { displayName } from './core/views.ts';
import { Phone } from './ui/phone.ts';
import { renderReceipts } from './ui/receipts.ts';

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
  const app = new PhoneApp(settings);
  const phone = new Phone(app, settings);
  phone.home = homeView;
  phone.lockView = lockView;
  phone.personViewFactory = personView;
  phone.meViewFactory = meViewFactory;
  phone.appMeta = appMeta;
  useHomeSettings(() => settings.home);
  const offCalls = installCallWatcher(phone);
  const offMusic = installMusic(phone);
  if (!settings.datingAsked) {
    // 0.25 起约会 App 默认显示（只改一次，之后按你的设置）
    settings.datingApp = true;
    settings.datingAsked = true;
  }
  phone.appRoot = appRoot;
  phone.openAppearance = () => {
    if (phone.locked) phone.unlock();
    const pane = phone.openApp('settings', settingsView);
    pane.popToRoot();
    // 控制条上的“外观”直接进外观页
    phone.openDetail(pane, settingsPage('look'));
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
    phone.notify(title, text + more, () => openConversation(phone, isGroup ? String(last.payload.group) : last.actor, isGroup));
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
  const receipts = () => {
    clearTimeout(receiptTimer);
    receiptTimer = setTimeout(() => {
      try {
        renderReceipts(app, settings.receipts);
      } catch (e) {
        console.error('[stphone] 回执渲染失败', e);
      }
    }, 50);
  };

  let lastStatus = app.status;
  const syncTime = () => {
    const s = app.state;
    const t = s ? storyNow(s as Archive, app.chat()) : null;
    phone.setTime(timeStr(parts(t ? t.minutes : realMinutes())));
  };
  const clockTimer = setInterval(syncTime, 30_000);
  app.onChange(() => {
    syncTime();
    phone.update();
    checkNew();
    const s = app.state;
    phone.refreshLauncher(s ? totalUnread(s, app.chat()) : 0);
    receipts();
    if (app.status !== lastStatus) {
      lastStatus = app.status;
      if (app.status.kind === 'info' && phone.visible) phone.toast(app.status.text);
      if (app.status.kind === 'error') {
        if (phone.visible) phone.toast(app.status.text, 4000);
        else (globalThis as any).toastr?.warning?.(app.status.text, '特蕾莎小手机');
      }
    }
  });

  on(T.CHAT_CHANGED, () => {
    app.loadChat();
    phone.rebuild(false);
    receipts();
  });
  on(T.GENERATION_STARTED, (type: string, opts: unknown, dryRun: boolean) => app.onGenerationStarted(type, opts, dryRun));
  on(T.MESSAGE_RECEIVED, (index: number, type: string) => void app.onMessageReceived(Number(index), type));
  for (const name of [T.CHARACTER_MESSAGE_RENDERED, T.MESSAGE_SWIPED, T.MESSAGE_UPDATED, T.MESSAGE_EDITED, T.MESSAGE_DELETED, T.MORE_MESSAGES_LOADED]) {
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
  menuItem.textContent = '特蕾莎小手机';
  menuItem.title = '打开/收起特蕾莎小手机（Alt+P）';
  menuItem.addEventListener('click', () => phone.toggle());
  menu?.append(menuItem);

  // 斜杠命令：/phone show|hide|toggle|reset
  try {
    c.SlashCommandParser.addCommandObject(
      c.SlashCommand.fromProps({
        name: 'phone',
        helpString: '特蕾莎小手机：show 打开，hide 收起，toggle 切换，reset 复位位置',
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
      menuItem.remove();
      phone.destroy();
      document.querySelectorAll('.stphone-receipt-host').forEach(n => n.remove());
    },
  };
  console.info('[stphone] 特蕾莎小手机已加载');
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
