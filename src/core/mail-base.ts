/**
 * 信笺里的日常邮件模板：平台通知、账单、订阅、快递这类，不调用模型就能收几封，让信箱不空。
 * 只用在现代世界；内容不涉及剧情和任何人物。
 */
import { newId } from './archive.ts';
import { pushEvent, type ApplyContext } from './apply.ts';
import type { Archive } from './types.ts';

interface Tpl {
  name: string;
  addr: string;
  cat: 'service' | 'work' | 'school' | 'other';
  subject: string;
  text: string;
}

export const MAIL_BASE: Tpl[] = [
  { name: '视频会员', addr: 'noreply@vip-video.com', cat: 'service', subject: '你的会员将在 3 天后自动续费', text: '你好，\n\n你开通的连续包月会员将在 3 天后自动续费，扣款 25 元。\n不想续费的话，可以在“我的 - 会员中心 - 自动续费管理”里取消。\n\n感谢支持。' },
  { name: '外卖平台', addr: 'hi@eat-now.com', cat: 'service', subject: '本周红包已到账，最高减 15 元', text: '你的账户里有 3 个红包，本周日 23:59 前有效：\n· 满 30 减 8\n· 满 45 减 12\n· 满 60 减 15\n\n下单时会自动帮你用掉最划算的那个。' },
  { name: '快递助手', addr: 'notice@express-helper.com', cat: 'service', subject: '你有一个包裹待取件', text: '你的包裹已到达小区驿站，取件码 6-2-1087。\n驿站营业时间 9:00–21:00，超过 3 天未取会退回。' },
  { name: '信用卡中心', addr: 'bill@card-center.com', cat: 'service', subject: '本月账单已出', text: '尊敬的客户：\n\n你本期账单金额为 1,286.40 元，最后还款日为下月 8 日。\n可在 App 内设置自动还款，避免逾期。\n\n（这是系统邮件，请勿直接回复。）' },
  { name: '音乐 App', addr: 'weekly@music-app.com', cat: 'service', subject: '你这周听了 13 个小时', text: '你这周最常听的歌已经循环了 41 遍。\n我们根据你的口味，做了一个新的每日推荐歌单，点开看看有没有你喜欢的。' },
  { name: '云盘', addr: 'service@cloud-disk.com', cat: 'service', subject: '你的存储空间快满了', text: '你的云盘已使用 94%。\n照片备份可能会暂停。可以清理一下大文件，或者升级空间。' },
  { name: '账号安全', addr: 'security@account-center.com', cat: 'service', subject: '新设备登录提醒', text: '你的账号刚刚在一台新设备上登录。\n如果是你本人操作，忽略这封邮件就好；如果不是，请尽快修改密码。' },
  { name: '读书 App', addr: 'news@read-more.com', cat: 'other', subject: '你收藏的书降价了', text: '你书架里的 2 本书正在打折，限时 3 天。\n另外，你上次读到一半的那本，还剩 37% 没看完。' },
  { name: '健身房', addr: 'club@fit-life.com', cat: 'other', subject: '你已经 12 天没来了', text: '你的年卡还剩 241 天。\n本周六上午有免费的体验课，私教会带着做一套拉伸。想来的话回复“报名”就行。' },
  { name: '电影院', addr: 'tickets@cinema-plus.com', cat: 'service', subject: '本周上映：周五首映场开票了', text: '这周五有三部新片上映，首映场已经开票。\n会员购票每张减 5 元，选座越早越好。' },
];

/** 收几封日常邮件：随机挑 n 封最近没收过的 */
export function addBaseMails(a: Archive, ctx: ApplyContext, n = 3, rnd: () => number = Math.random): number {
  const had = new Set(a.events.filter(e => e.type === 'mail.send' && e.actor === 'ext').map(e => String(e.payload.subject ?? '')));
  const left = MAIL_BASE.filter(t => !had.has(t.subject));
  const pool = (left.length ? left : MAIL_BASE).slice();
  let added = 0;
  for (let i = 0; i < n && pool.length; i++) {
    const t = pool.splice(Math.floor(rnd() * pool.length), 1)[0]!;
    pushEvent(a, ctx, {
      type: 'mail.send',
      origin: 'system',
      actor: 'ext',
      payload: { mail: newId('ml'), to: 'user', style: 'email', subject: t.subject, text: t.text, span: 1, ext: { name: t.name, addr: t.addr }, cat: t.cat },
    });
    added++;
  }
  return added;
}
