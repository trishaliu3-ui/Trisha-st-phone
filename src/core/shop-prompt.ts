/** 商店的商品生成提示词 */
import { isEventEffective, type ChatView, idSet } from './archive.ts';
import { describeNow } from './context.ts';
import { storyNow } from './clock.ts';
import { formatMoney, walletState } from './social.ts';
import { orderLabel, shopState } from './shop.ts';
import { PROTOCOL_VERSION, type Archive } from './types.ts';
import { compose, layered } from './layers.ts';
import { displayName } from './views.ts';

export type ShopMode = 'home' | 'search' | 'gift' | 'category';

export interface ShopInput {
  mode: ShopMode;
  charName: string;
  userName: string;
  lore: string;
  recentStory: { speaker: string; text: string }[];
  memory?: string;
  query?: string;
  person?: string;
  category?: string;
}

const SHOP_INTRO = `你是“小手机”插件里「商店」App 的商品生成器。你不写剧情，只按格式输出商品，程序校验后上架。`;
const SHOP_RULES = `1. 商品、店铺、价格水平、配送方式都要符合剧情的世界观和时代（现代都市就是网购平台；古代、架空、末日、校园等世界按那个世界的“集市/商行/补给站/小卖部”来写，但仍然是能在手机上下单的形式）。货币按 {{user}} 钱包的币种和这个世界的物价，price 写“元”为单位的数字（可以带两位小数）。
2. 每个商品写 imgq：2~4 个英文单词（颜色 + 材质 + 物品），描述商品外观，用来搜配图，不要写品牌。
3. 商品要具体、有生活感：真实感的名称（品牌风格、规格、款式写进名称）、店铺名、一句卖点 desc、图片描述 image（像商品主图上看到的样子）、分类 category（2~4 个字）、标签 tags、评分 rating（3.5~5.0）、销量 sold、选项 options（如颜色、尺码、口味，没有就空数组）、标准配送天数 days（同城/跑腿可以是 0.1~0.3，普通 1~4 天，海外 7 天以上）。有折扣时给原价 orig。
4. 每个商品带 2~3 条买家评价 reviews：网名、星级、评价内容，风格各不相同（认真长评、敷衍好评、带图党、吐槽差评、追评），符合这个世界的人说话的方式。
5. 价格有高有低，同一批里不要全是同一类东西。不要出现违法、危险的商品。
6. 你是一个购物平台，不是旁白：平台不知道剧情，也不知道任何人的心事。商品名称、描述、评价里不要出现剧情人物、剧情事件、人物的性格或内心。
7. 送礼推荐（reason）只能用 {{user}} 自己亲眼见过、亲耳听过的事：下方【{{user}} 知道的关于 TA 的事】里的内容。不要写 TA 的内心想法、没对 {{user}} 说过的秘密、设定里写了但 {{user}} 还不知道的背景，也不要替 TA 下结论（“TA 一定会喜欢”“TA 嘴上不说其实……”）。
8. reason 语气克制、像朋友随口给的建议，一句话，十几个字到二十几个字。不要夸张、不要把人设放大成标签（不要写“傲娇的 TA”“高冷的 TA”）。拿不准就写通用、实用的理由，每个商品的理由都要不同。

商品提议格式：
{"type":"shop.item","origin":"npc_initiative","item":{"name":"…","price":"<价格>","orig":"<原价，没折扣就省略>","shop":"…","desc":"…","image":"…","category":"…","tags":["…"],"rating":"<3.5~5.0>","sold":"<销量>","options":[{"name":"<选项名>","values":["<选项>","<选项>"]}],"days":"<配送天数>","imgq":"…","reviews":[{"name":"…","stars":"<1~5>","text":"…"}],"reason":"（可选）","for":"（送礼时写人物ID）","query":"（搜索时写搜索词）"}}`;
const SHOP_FORMAT = `只输出
<stphone_update>{"v":${PROTOCOL_VERSION},"proposals":[...]}</stphone_update>
不要输出其他文字。`;
const RULES = layered('好物', SHOP_INTRO, SHOP_RULES, SHOP_FORMAT);
/** 不是送礼时不带送礼推荐那两条（7、8） */
const RULES_NO_GIFT = compose('好物', SHOP_INTRO, SHOP_RULES.split('\n').filter(l => !/^(7|8)\. /.test(l)).join('\n'), SHOP_FORMAT);

export function buildShopPrompt(a: Archive, chat: ChatView, input: ShopInput): { system: string; user: string } {
  const st = shopState(a, chat);
  const w = walletState(a, chat);
  const recent = [...st.items.values()].sort((x, y) => y.seq - x.seq).slice(0, 20).map(i => `- ${i.name}｜${formatMoney(i.price, w.currency)}｜${i.category}`);
  const bought = st.orders.slice(0, 8).map(o => `- ${orderLabel(o)}${o.to !== 'user' ? `（送给 ${displayName(a, o.to)}）` : ''}`);
  let task: string;
  switch (input.mode) {
    case 'home':
      task = '任务：{{user}} 打开了商店首页。生成 8~10 个“猜你喜欢”的商品。平台只知道季节、天气、{{user}} 大概的身份（学生 / 上班族等）和 TA 在这里买过、搜过什么，所以推荐的是这类人常买的日常好物、当季热卖、和买过的东西相关的商品。不要写 reason，不要提剧情和任何人物。不要和已上架的重复。';
      break;
    case 'search':
      task = `任务：{{user}} 搜索了「${input.query ?? ''}」。生成 6~10 个符合搜索词的商品（不同价位、不同店铺，有爆款也有小众），每个商品写 "query":"${input.query ?? ''}"。如果这个东西在这个世界里不存在，就给最接近的替代品。`;
      break;
    case 'category':
      task = `任务：{{user}} 点开了「${input.category ?? ''}」分类。生成 6~8 个这个分类下的商品，category 写「${input.category ?? ''}」。`;
      break;
    case 'gift': {
      const p = input.person ? a.people[input.person] : undefined;
      task = `任务：{{user}} 想给 ${p ? `${p.name}(${p.id})` : 'TA'} 挑礼物。生成 6~8 个可以送给 TA 的商品，每个都写 "for":"${input.person ?? ''}" 和 reason。按 {{user}} 知道的 TA 的年龄身份、看得到的爱好、两人现在的关系来选：关系一般时选稳妥实用的，不要太贵重或太暧昧；至少一半是不会出错的通用礼物。${p ? `\n【{{user}} 知道的关于 TA 的事】\n${knownAbout(a, chat, p.id)}` : ''}`;
      break;
    }
  }
  const sections = [
    `【当前剧情时间】\n${describeNow(storyNow(a, chat), a, chat)}`,
    `【世界观（只用来决定商品和物价像不像这个世界）】\n${input.lore ? input.lore.slice(0, 800) : '（无）'}`,
    `【{{user}} 的钱包】\n${w.initialized ? `币种 ${w.currency}，余额 ${formatMoney(w.available, w.currency)}` : '还没设置，按世界观常见的货币和物价来'}`,
    `【已上架的商品（不要重复）】\n${recent.join('\n') || '（无）'}`,
    `【{{user}} 最近买过】\n${bought.join('\n') || '（无）'}`,
    ...(input.mode === 'gift' ? [`【最近剧情（只用来判断 {{user}} 亲眼看到过什么）】\n${input.recentStory.slice(-4).map(m => `${m.speaker}：${m.text}`).join('\n') || '（无）'}`] : []),
    task,
  ];
  const sub = (s: string) => s.replaceAll('{{user}}', input.userName).replaceAll('{{char}}', input.charName);
  return { system: sub(input.mode === 'gift' ? RULES : RULES_NO_GIFT), user: sub(sections.join('\n\n')) };
}

/** {{user}} 亲眼见过的关于这个人的事：私聊记录、TA 的朋友圈、TA 的公开广场帖子（实名的） */
function knownAbout(a: Archive, chat: ChatView, pid: string): string {
  const lines: string[] = [];
  const p = a.people[pid];
  if (p?.birthday) lines.push(`生日 ${p.birthday}`);
  const evs = a.events.filter(e => isEventEffective(a, e, chat) && !idSet(a.deletedEvents).has(e.id));
  const dm = evs.filter(e => e.type === 'dm.send' && !e.payload.group && (e.actor === pid || e.payload.to === pid)).slice(-12);
  if (dm.length) lines.push('最近的私聊：', ...dm.map(e => `  ${e.actor === 'user' ? '{{user}}' : 'TA'}：${String(e.payload.text ?? '').slice(0, 60)}`));
  const moments = evs.filter(e => e.type === 'moment.post' && e.actor === pid && e.payload.visibility !== 'private').slice(-4);
  if (moments.length) lines.push('TA 的朋友圈：', ...moments.map(e => `  ${String(e.payload.text ?? '').slice(0, 60)}${e.payload.image ? ` [图片：${String(e.payload.image)}]` : ''}`));
  return lines.join('\n') || '（几乎不了解 TA，只能选通用的礼物）';
}
