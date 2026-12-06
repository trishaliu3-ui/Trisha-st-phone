/** 商店的商品生成提示词 */
import type { ChatView } from './archive.ts';
import { describeNow } from './context.ts';
import { storyNow } from './clock.ts';
import { formatMoney, walletState } from './social.ts';
import { orderLabel, shopState } from './shop.ts';
import { PROTOCOL_VERSION, type Archive } from './types.ts';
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

const RULES = `你是“小手机”插件里「商店」App 的商品生成器。你不写剧情，只按格式输出商品，程序校验后上架。

规则：
1. 商品、店铺、价格水平、配送方式都要符合剧情的世界观和时代（现代都市就是网购平台；古代、架空、末日、校园等世界按那个世界的“集市/商行/补给站/小卖部”来写，但仍然是能在手机上下单的形式）。货币按 {{user}} 钱包的币种和这个世界的物价，price 写“元”为单位的数字（可以带两位小数）。
2. 商品要具体、有生活感：真实感的名称（品牌风格、规格、款式写进名称）、店铺名、一句卖点 desc、图片描述 image（像商品主图上看到的样子）、分类 category（2~4 个字）、标签 tags、评分 rating（3.5~5.0）、销量 sold、选项 options（如颜色、尺码、口味，没有就空数组）、标准配送天数 days（同城/跑腿可以是 0.1~0.3，普通 1~4 天，海外 7 天以上）。有折扣时给原价 orig。
3. 每个商品带 2~3 条买家评价 reviews：网名、星级、评价内容，风格各不相同（认真长评、敷衍好评、带图党、吐槽差评、追评），符合这个世界的人说话的方式。
4. 价格有高有低，同一批里不要全是同一类东西。不要出现违法、危险的商品。
5. 送礼推荐时，要贴合收礼人的人设、喜好、和 {{user}} 的关系与当前剧情，reason 写为什么适合 TA（一句话，像朋友给建议）。只能基于资料里写到的信息，不要编造对方没有表现过的喜好。

商品提议格式：
{"type":"shop.item","origin":"npc_initiative","item":{"name":"…","price":39.9,"orig":59,"shop":"…","desc":"…","image":"…","category":"…","tags":["…"],"rating":4.8,"sold":2300,"options":[{"name":"颜色","values":["奶白","雾蓝"]}],"days":2,"reviews":[{"name":"…","stars":5,"text":"…"}],"reason":"（可选）","for":"（送礼时写人物ID）","query":"（搜索时写搜索词）"}}

输出格式：只输出
<stphone_update>{"v":${PROTOCOL_VERSION},"proposals":[...]}</stphone_update>
不要输出其他文字。`;

export function buildShopPrompt(a: Archive, chat: ChatView, input: ShopInput): { system: string; user: string } {
  const st = shopState(a, chat);
  const w = walletState(a, chat);
  const recent = [...st.items.values()].sort((x, y) => y.seq - x.seq).slice(0, 20).map(i => `- ${i.name}｜${formatMoney(i.price, w.currency)}｜${i.category}`);
  const bought = st.orders.slice(0, 8).map(o => `- ${orderLabel(o)}${o.to !== 'user' ? `（送给 ${displayName(a, o.to)}）` : ''}`);
  let task: string;
  switch (input.mode) {
    case 'home':
      task = '任务：{{user}} 打开了商店首页。生成 8~10 个“猜你喜欢”的商品：结合 {{user}} 的身份、正在发生的剧情、季节天气和最近买过的东西，也混一些随手会买的日常好物。不要和已上架的重复。';
      break;
    case 'search':
      task = `任务：{{user}} 搜索了「${input.query ?? ''}」。生成 6~10 个符合搜索词的商品（不同价位、不同店铺，有爆款也有小众），每个商品写 "query":"${input.query ?? ''}"。如果这个东西在这个世界里不存在，就给最接近的替代品。`;
      break;
    case 'category':
      task = `任务：{{user}} 点开了「${input.category ?? ''}」分类。生成 6~8 个这个分类下的商品，category 写「${input.category ?? ''}」。`;
      break;
    case 'gift': {
      const p = input.person ? a.people[input.person] : undefined;
      task = `任务：{{user}} 想给 ${p ? `${p.name}(${p.id})` : 'TA'} 挑礼物。生成 6~8 个适合送给 TA 的商品，每个都写 "for":"${input.person ?? ''}" 和 reason。考虑 TA 的人设、年龄身份、最近剧情里发生的事、两人现在的关系（太贵重或太暧昧的礼物要符合关系阶段，也可以给几个稳妥的选择）。${p ? `\nTA 的资料：${p.summary}${p.speechStyle ? `；说话风格：${p.speechStyle}` : ''}${p.birthday ? `；生日 ${p.birthday}` : ''}` : ''}`;
      break;
    }
  }
  const sections = [
    `【当前剧情时间】\n${describeNow(storyNow(a, chat))}`,
    `【角色与世界设定摘录】\n${input.lore || '（无）'}`,
    ...(input.memory ? [`【长期记忆】\n${input.memory}`] : []),
    `【{{user}} 的钱包】\n${w.initialized ? `币种 ${w.currency}，余额 ${formatMoney(w.available, w.currency)}` : '还没设置，按世界观常见的货币和物价来'}`,
    `【已上架的商品（不要重复）】\n${recent.join('\n') || '（无）'}`,
    `【{{user}} 最近买过】\n${bought.join('\n') || '（无）'}`,
    `【最近剧情】\n${input.recentStory.map(m => `${m.speaker}：${m.text}`).join('\n') || '（无）'}`,
    task,
  ];
  const sub = (s: string) => s.replaceAll('{{user}}', input.userName).replaceAll('{{char}}', input.charName);
  return { system: sub(RULES), user: sub(sections.join('\n\n')) };
}
