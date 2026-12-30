// 5.4 上手：主屏幕上的“开始使用”几步。哪几步、做完没有、点了去哪，都在这里定；界面（home.ts）只负责画和跳转。
// 原则：几步都能直接点过去做；不挡任何操作；随时能点“不再显示”；都做完了自己消失。

export type GuideStepId = 'style' | 'people' | 'time' | 'first' | 'reply';

export interface GuideInput {
  /** 选过“用法”（省额度 / 平衡 / 沉浸 / 只看不动） */
  playStyle: boolean;
  /** 通讯录里的人（拉黑的不算），按加进来的先后 */
  contacts: { id: string; name: string; blocked?: boolean; addedSeq?: number }[];
  /** 剧情时间有来处（MVU、状态栏、手动设过），不是电脑上的真实时间 */
  storyTime: boolean;
  /** 自己发过私聊或群聊 */
  sentFirst: boolean;
  /** 看过“回复方式” */
  replyChosen: boolean;
}

export interface GuideStep {
  id: GuideStepId;
  label: string;
  hint: string;
  done: boolean;
  /** “发第一条消息”这一步：点了直接打开这个人的聊天 */
  personId?: string;
}

/** 第一个能聊的人：最早加进通讯录、没拉黑的 */
export function firstContact(contacts: GuideInput['contacts']): GuideInput['contacts'][number] | undefined {
  return contacts.filter(c => !c.blocked).sort((a, b) => (a.addedSeq ?? 0) - (b.addedSeq ?? 0))[0];
}

export function guideSteps(x: GuideInput): GuideStep[] {
  const who = firstContact(x.contacts);
  return [
    { id: 'style', label: '选一个用法', hint: '不选就是“平衡”（推荐）；想省额度、更沉浸或只看不动再来选', done: x.playStyle },
    { id: 'people', label: '导入人物', hint: '从角色卡和世界书里选要放进手机的人', done: x.contacts.length > 0 },
    { id: 'time', label: '设好剧情时间', hint: '有 MVU 或状态栏会自动读；没有就手动设一次', done: x.storyTime },
    who
      ? { id: 'first', label: '发第一条消息', hint: `和${who.name}说句话，随便聊点什么`, done: x.sentFirst, personId: who.id }
      : { id: 'first', label: '发第一条消息', hint: '导入人物以后，打开一个人的聊天说句话', done: x.sentFirst },
    { id: 'reply', label: '选回复方式', hint: '对方自动回、手动让 TA 回，还是跟正文一起回', done: x.replyChosen },
  ];
}

/** 下一步该做哪一步（第一个没做完的）；都做完了是 undefined */
export function guideNext(steps: GuideStep[]): GuideStep | undefined {
  return steps.find(s => !s.done);
}

/** 进度文字，比如“2/5” */
export function guideProgress(steps: GuideStep[]): string {
  return `${steps.filter(s => s.done).length}/${steps.length}`;
}

/** 引导最下面的一行小技巧：手机上这几个藏起来的操作最容易找不到。一次只放一条（不占地方），每做完一步换一条 */
export const GUIDE_TIPS = ['状态栏右边往下拉（电脑上点一下）是控制中心，左边是通知', '长按图标有快捷菜单，还能排主屏幕', '收起后长按小手机有快捷操作'];

export function guideTip(steps: GuideStep[]): string {
  return `小技巧：${GUIDE_TIPS[steps.filter(s => s.done).length % GUIDE_TIPS.length]}`;
}
