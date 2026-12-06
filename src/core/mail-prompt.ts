/**
 * 收邮件：学校、公司、平台、国外的朋友或合作方这些“不在通讯录里”的来信。
 * 人物列表里的人不在这里写（他们用自己的身份、在正文更新里写信）。
 */
import type { ChatView } from './archive.ts';
import { describeNow } from './context.ts';
import { storyNow } from './clock.ts';
import { mailState, mailPartyName, MAIL_CATS, type Mail } from './mail.ts';
import { PROTOCOL_VERSION, type Archive } from './types.ts';
import { SHARED_RULES } from './style.ts';
import { displayName } from './views.ts';

export interface MailFetchInput {
  charName: string;
  userName: string;
  lore: string;
  persona: string;
  recentStory: { speaker: string; text: string }[];
  /** 'inbox' = 收新邮件；'reply' = {{user}} 写给外部的邮件送到了，对方回信 */
  mode: 'inbox' | 'reply';
  /** mode=reply：{{user}} 寄出的那封 */
  mail?: Mail;
}

const RULES = `你是“小手机”里「信件」App 的收件服务器，模拟{{user}}这个人在这个世界里会收到的“外部来信”：不在手机通讯录里的人和机构写来的邮件。你不写剧情，只按格式输出，程序校验后放进收件箱。

${SHARED_RULES}

外部来信的要求：
1. 发件人从{{user}}的身份和世界观里来：学生会收到学校（教务处、学院、导师、社团、图书馆）的邮件；上班族会收到公司（HR、部门、同事、客户、合作方）的邮件；在国外读书、工作或有国外朋友 / 合作方的，会收到外文邮件；也可以有平台和服务（快递、银行、订阅、报名确认），但要具体，不写广告垃圾邮件。按设定里能确定的身份来，确定不了就只写最普通、不会出错的那类（比如常用平台的账户通知），宁可少写。
2. 发件人只知道自己那个身份能知道的事：学校只知道学籍和课程，公司只知道工作，平台只知道账户。不要让机构知道剧情里的私事、感情、秘密，也不要通过邮件透露剧情里还没揭晓的事。
3. 【人物列表】里的人不要在这里写信（他们会用自己的身份写），也不要冒充他们。
4. 内容要具体、像真的：有具体的日期、时间、地点、编号、附件名（写成“附件：xxx.pdf”），和【当前剧情时间】对得上（开学、期中、截止日、月底结算、节假日安排）。不同发件人的格式和语气要不同：正式通知、简短的同事邮件、热情的外国朋友、冷冰冰的系统通知，各有各的样子。不要套同一个模板，不要和收件箱里已有的主题重复。
5. 外文邮件：发件人用自己的语言写（英文、日文等），lang 写语言代码（en、ja……），translation 写自然的中文翻译。中文邮件不写 lang 和 translation。
6. 如果这个世界没有电子邮件（古代、奇幻、末日等），就用 style "letter" 写这个世界里会有的来信（官府文书、书院、商行、驿站），或者返回空数组。
7. 不是每次都要有新邮件。没有合理的来信就返回空数组。`;

const FORMAT = `输出格式：只输出
<stphone_update>{"v":${PROTOCOL_VERSION},"proposals":[
  {"type":"mail.send","origin":"npc_initiative","actor":"ext","from":{"name":"发件人或机构名","addr":"邮箱地址"},"cat":"school | work | service | personal | other","style":"email","subject":"主题","content":{"text":"正文"},"lang":"（外文时）en","translation":"（外文时）中文翻译","replyTo":"（回信时）原邮件事件 ID"}
]}</stphone_update>
不要输出其他文字。`;

export function buildMailPrompt(a: Archive, chat: ChatView, input: MailFetchInput): { system: string; user: string } {
  const ms = mailState(a, chat);
  const who = (id: string) => displayName(a, id);
  // 只给外部来信：联系人写给 {{user}} 的信是私事，学校、公司不知道
  const inbox = ms.mails.filter(m => m.to === 'user' && m.delivered && m.from === 'ext').slice(0, 15).map(m => `- ${mailPartyName(m, 'from', who)}${m.from === 'ext' ? `（${MAIL_CATS[m.cat]}）` : ''}：${m.subject || m.body.slice(0, 20)}`);
  const sent = ms.mails.filter(m => m.from === 'user' && m.to === 'ext').slice(0, 6).map(m => `- 给 ${mailPartyName(m, 'to', who)}${m.ext?.addr ? ` <${m.ext.addr}>` : ''}：${m.subject || m.body.slice(0, 20)}`);
  const people = Object.values(a.people).map(p => p.name).join('、') || '（无）';
  let task: string;
  if (input.mode === 'reply' && input.mail) {
    const m = input.mail;
    task = `任务：{{user}} 写给 ${m.ext?.name ?? '对方'}${m.ext?.addr ? ` <${m.ext.addr}>` : ''} 的邮件刚刚送到了。按对方的身份判断会不会回、多久回、怎么回：机构按它的办事方式回（可能是自动回复、可能要过几天、可能只说“已收到”）；地址不像真实存在的，可以返回一封“退信”（发件人 Mail Delivery System）；个人按自己的语气和语言回。回信写 "replyTo":"${m.eventId}"，from 用对方的名字和地址，cat 和原来的对象相符。也可以不回（返回空数组）。
{{user}} 寄出的内容：
主题：${m.subject || '（无主题）'}
${m.body.slice(0, 3000)}`;
  } else {
    task = '任务：{{user}} 打开了邮箱、刷新收件箱。按上面的要求，判断此刻会不会有 0~3 封新的外部来信。';
  }
  const sections = [
    `【当前剧情时间】\n${describeNow(storyNow(a, chat))}`,
    `【{{user}} 的身份（用户设定）】\n${input.persona || '（没有写，只能从剧情和世界观推断）'}`,
    `【世界观摘录】\n${input.lore ? input.lore.slice(0, 1500) : '（无）'}`,
    `【最近剧情（只用来判断{{user}}现在的身份和处境，不要把剧情里的私事写进机构邮件）】\n${input.recentStory.slice(-4).map(x => `${x.speaker}：${x.text.slice(0, 300)}`).join('\n') || '（无）'}`,
    `【人物列表（这些人不在这里写信）】\n${people}`,
    `【收件箱里已有的外部来信（不要重复）】\n${inbox.join('\n') || '（空）'}`,
    `【{{user}} 写给外部的】\n${sent.join('\n') || '（无）'}`,
    task,
  ];
  const sub = (s: string) => s.replaceAll('{{user}}', input.userName).replaceAll('{{char}}', input.charName);
  return { system: sub(`${RULES}\n\n${FORMAT}`), user: sub(sections.join('\n\n')) };
}
