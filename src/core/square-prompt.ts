/** 广场（类似 Twitter）的生成提示词 */
import type { ChatView } from './archive.ts';
import { describeNow } from './context.ts';
import { storyNow } from './clock.ts';
import { displayName } from './views.ts';
import { PROTOCOL_VERSION, type Archive } from './types.ts';
import { compose, layered } from './layers.ts';
import { GUARD_BUDGET, personGuard } from './style.ts';
import { SQ_LIVE_RULE, voiceTail } from './square-live.ts';
import { LANGS, likeCount, repostCount, sqName, squareState, type SqPost, type SquareState } from './square.ts';

export type SquareMode = 'feed' | 'trends' | 'topic' | 'react' | 'dm' | 'account';

export interface SquareInput {
  mode: SquareMode;
  charName: string;
  userName: string;
  lore: string;
  recentStory: { speaker: string; text: string }[];
  memory?: string;
  /** topic：话题；account：账号；dm：私信对象；react：玩家刚发的帖子 */
  tag?: string;
  account?: string;
  post?: string;
  /** 外国网友比例、每次刷新的数量 */
  foreign?: 'few' | 'some' | 'many';
  batch?: 'small' | 'medium' | 'large';
  /** 平台氛围 */
  platform?: SquarePlatform;
  /** 广场像真的社交平台（4.5，设置里开了才带那段规则） */
  live?: boolean;
}

export type SquarePlatform = 'auto' | 'weibo' | 'xhs' | 'x' | 'tieba' | 'douban' | 'forum';

export const PLATFORM_LABEL: Record<SquarePlatform, string> = { auto: '按世界观自动', weibo: '微博', xhs: '小红书', x: 'X（推特）', tieba: '贴吧', douban: '豆瓣', forum: '论坛 / 校园墙' };

/** 各平台的网络氛围（只写说话习惯和内容类型，不写某一类人的刻板印象） */
export const PLATFORM_VIBE: Record<Exclude<SquarePlatform, 'auto'>, string> = {
  weibo: '像微博：热搜驱动，吃瓜和转发多，评论区抢热评、玩梗、带节奏；营销号、媒体号、超话粉丝、明星工作室都在；常见“#话题#”“转发微博”“前排”“已老实”“蹲后续”。',
  xhs: '像小红书：分享和种草为主，标题感强（“姐妹们”“谁懂啊”“救命”），爱用列点和 emoji 分段；探店、穿搭、学习打卡、求助避雷、情感树洞；评论区互称宝子、问链接、“码住”“已三刷”；也有人质疑广告。',
  x: '像 X / Twitter：短、快、碎碎念多；中英混杂、外国网友多；引用转发吐槽、长串 thread、meme 图；同人圈和追星活跃；说话更随意，缩写和英文梗多（lol, ngl, tbh）。',
  tieba: '像贴吧：楼层制，标题直白甚至标题党；老哥口吻、抬杠、复读、“楼主”“沙发”“前排出售瓜子”“图呢”“典”“绷不住了”；嘴毒但不辱骂真实群体；也有认真解答的老吧友。',
  douban: '像豆瓣：小组文化，发帖认真、分段长；书影音评分、吐槽、生活记录、“求助”“扒一扒”“有无姐妹”；语气偏文艺或冷幽默，楼里常见“dd”“马”“蹲”。',
  forum: '像论坛或校园墙：匿名投稿、表白墙、失物招领、二手转让、吐槽食堂和老师、求组队；版主和管理员偶尔出现；熟面孔互相认识。',
};

/** 网友的性格类型：每批里混着来，不要所有人一个味道 */
const ARCHETYPES = '吃瓜群众（只问后续）、段子手（接梗造梗）、理中客（“我说两句”）、杠精（爱抬杠，但不人身攻击、不骂任何群体）、夸夸党、科普党（认真长评、可能也会说错）、潜水的（一句“+1”）、追星 / 圈地自萌、阴阳怪气老哥、长文分享者、情绪树洞、外国网友、广告营销号、官方账号（很少）';

const SQ_INTRO = `你是“小手机”插件里「广场」App 的内容生成器。广场是一个公开社交平台（具体像哪个平台、什么氛围，看【平台氛围】）：不用加好友，谁都可以看、点赞、评论、转发、引用、关注、私信。你不写剧情，只按格式输出候选提议，程序校验后生效。`;
const SQ_RULES = `世界观：
1. 广场存在于剧情的世界里，用户来自这个世界观允许的地方。平台的风格、能聊的事、科技水平都要符合世界设定（古代/架空/校园/末日等世界就按该世界的“网络”来写）。
2. 用户分两类：
   - 路人账号：大多数内容来自他们。先用 sq.account 创建再发帖。网名、简介、粉丝数都要像真的（网名常见的是名字缩写、谐音梗、“xx 的 xx”、一串字母、表情符号，也有很土的；简介很多人空着或只写一句，不要每个都有意境）：有学生、打工人、追星的、营销号、新闻号、段子手、宠物博主、摄影、游戏、地方号、外国网友……多数是普通人（几十到几千粉），少数大 V。
   - 认识的人：人物列表里的人可能也有账号，但只在符合人设时才有（不爱上网的人就没有）。可以是实名（open=true，熟人一看就知道是谁），也可以是小号（open=false，网名看不出是谁）。用 account.person 写人物 ID。他们发的内容要符合人设、当前剧情和知识范围，不能泄露他们不会公开说的事。
3. {{user}} 有自己的网名账号（ID "user"）。你永远不能替 {{user}} 发帖、点赞、转发、关注或私信；actor 不能是 "user"。路人不知道 {{user}} 是谁，除非剧情里已经公开。
4. 语言与说话风格（非常重要）：
   - 每个账号有 lang（zh/en/ja/ko/fr/de/es/ru/pt/it/th/vi/ar）和 region，用自己的语言发帖。世界观里有哪些国家、地区、语言，就只用那些；架空或古代世界没有“外国”的，就用这个世界里的不同地域、方言和阶层来体现差异。
   - 非中文的帖子和私信，content.text 写原文，content.trans 写自然的中文翻译。中文帖子不写 trans。
   - 写出各地真实网友的说话习惯（缩写、网络用语、标点、敬语和语气），但要因人而异：同一个国家的人说话也各不相同，不要每个外国账号都塞满同几个梗词或表情，像真人随手发的就好。
   - 中文账号也要有差别：年龄、职业、圈子、性格不同，用词、长短、标点习惯就不同；营销号、新闻号、个人号的口吻明显不一样。不要每条都一个腔调，也不要每条都玩梗。
5. 帖子内容要有生活感和多样性：吐槽、日常、新闻、求助、晒图（content.image 写图片描述）、抬杠、玩梗、广告、深夜 emo、和剧情世界里正在发生的事有关的讨论。可以带 #话题#。不要写成剧情旁白。
6. ID：只能引用下方列出的账号 ID 和帖子 ID。新账号用 sq.account 的 ref，同批里用 "$ref" 引用；同批新帖子也可以用 "$帖子的ref" 被回复或引用。
7. ago：帖子大概是多少分钟以前发的（0=刚刚）。likes / reposts：除了你单独列出的互动之外，帖子已有的点赞、转发数，按账号影响力给，普通人通常是 0~几十。

可用提议（JSON）：
- 新账号：{"ref":"a1","type":"sq.account","origin":"npc_initiative","account":{"handle":"英文/拼音用户名","name":"网名","bio":"简介","lang":"<语言代码>","region":"国家/地区","followers":"<粉丝数>","following":"<关注数>","verified":false,"person":"可选，人物ID","open":false}}
- 发帖：{"ref":"p1","type":"sq.post","origin":"npc_initiative","actor":"账号ID或$ref","content":{"text":"原文","trans":"中文翻译（非中文时）","image":"可选，图片描述"},"lang":"<语言代码>","tags":["话题"],"ago":"<几分钟前>","likes":"<点赞数>","reposts":"<转发数>"}
- 回复：sq.post 加 "replyTo":"帖子ID"；引用转发：加 "quote":"帖子ID"
- 点赞 / 转发：{"type":"sq.like","origin":"npc_initiative","actor":"账号ID","post":"帖子ID"}（sq.repost 同理）
- 关注：{"type":"sq.follow","origin":"npc_initiative","actor":"账号ID","target":"user 或账号ID"}
- 私信 {{user}}：{"type":"sq.dm","origin":"npc_initiative","actor":"账号ID","content":{"text":"…","trans":"…"}}
- 热搜：{"type":"sq.trend","origin":"npc_initiative","topics":[{"tag":"话题","heat":"<热度数字>","desc":"一句话说明","story":false}]}（story=true 表示和剧情里正在发生的事有关）`;
const SQ_FORMAT = `只输出
<stphone_update>{"v":${PROTOCOL_VERSION},"proposals":[...]}</stphone_update>
不要输出其他文字。`;
const RULES = layered('回声广场', SQ_INTRO, SQ_RULES, SQ_FORMAT);
/** 私信回复用的精简版：只要世界观、说话风格和私信的格式（不带发帖、热搜、点赞那些） */
const DM_FEATURE = SQ_RULES.split('\n')
  .filter(l => !/^(5|7)\. |^- (新账号|发帖|回复|点赞|关注|热搜)/.test(l))
  .join('\n');
const DM_RULES = compose('回声广场', SQ_INTRO, DM_FEATURE, SQ_FORMAT);
/** 开着“广场像真的社交平台”时用的两份（同样的规则 + 那一段） */
const RULES_LIVE = compose('回声广场', SQ_INTRO, `${SQ_RULES}\n\n${SQ_LIVE_RULE}`, SQ_FORMAT);
const DM_RULES_LIVE = compose('回声广场', SQ_INTRO, `${DM_FEATURE}\n\n${SQ_LIVE_RULE}`, SQ_FORMAT);

const fmtPost = (a: Archive, st: SquareState, p: SqPost) => {
  const extra = [p.replyTo ? `回复 ${p.replyTo}` : '', p.quote ? `引用 ${p.quote}` : ''].filter(Boolean).join('，');
  const flags = [p.deleted ? '作者已删除' : '', p.lottery ? (p.lottery.drawn ? `抽奖已开奖：${p.lottery.drawn.map(id => (id === 'user' ? '{{user}}' : sqName(a, st, id))).join('、') || '没人中'}` : `抽奖帖，抽 ${p.lottery.count} 个，还没开奖`) : '', p.live ? '文字直播' : ''].filter(Boolean).join('，');
  return `[${p.id}] ${sqName(a, st, p.author)}(${p.author})${extra ? `（${extra}）` : ''}${flags ? `【${flags}】` : ''}：${p.text}${p.trans ? `（中文：${p.trans}）` : ''}${p.image ? ` [图片：${p.image}]` : ''}｜赞 ${likeCount(p)} 转 ${repostCount(p)} 评 ${p.replies.length}`;
};

export function buildSquarePrompt(a: Archive, chat: ChatView, input: SquareInput): { system: string; user: string } {
  const st = squareState(a, chat, { story: true });
  const people = Object.values(a.people)
    .filter(p => !p.status)
    .map(p => `- ${p.id}｜${p.name}｜${p.summary}${p.speechStyle ? `｜说话风格：${p.speechStyle}` : ''}${personGuard(a, chat, p, { budget: GUARD_BUDGET.crowd, publicOnly: true })}`);
  const accounts = [...st.accounts.values()]
    .sort((x, y) => y.seq - x.seq)
    .slice(0, 40)
    .filter(x => !a.sqMe?.blocked?.includes(x.id))
    .map(x => `- ${x.id}｜${x.name} @${x.handle}｜${LANGS[x.lang] ?? x.lang}${x.region ? `·${x.region}` : ''}｜粉丝 ${x.baseFollowers}${x.verified ? '｜认证' : ''}${x.person ? `｜是 ${displayName(a, x.person)}(${x.person}) 的${x.open ? '实名' : '小号'}账号` : ''}｜${x.bio}${voiceTail(x)}${st.following.has(x.id) ? '｜{{user}} 关注了' : ''}${st.followers.has(x.id) ? '｜关注了 {{user}}' : ''}`);
  const posts = [...st.posts.values()].sort((x, y) => y.seq - x.seq);
  const recent = posts.filter(p => p.author !== 'user').slice(0, 24).reverse().map(p => fmtPost(a, st, p));
  const mine = posts.filter(p => p.author === 'user').slice(0, 8).reverse().map(p => {
    const replies = p.replies.map(r => st.posts.get(r)!).filter(Boolean).slice(-6);
    return [fmtPost(a, st, p), ...replies.map(r => `    └ ${fmtPost(a, st, r)}`)].join('\n');
  });
  const me = a.sqMe;
  const plat = input.platform && input.platform !== 'auto' ? PLATFORM_VIBE[input.platform] : '';
  const foreign = input.foreign === 'few' ? '外地 / 外国用户很少，以本地用户为主' : input.foreign === 'many' ? '外地 / 外国用户比较多' : '有一部分外地 / 外国用户';

  let task: string;
  switch (input.mode) {
    case 'feed':
      task = `任务：{{user}} 刷新了广场首页。生成一批新内容：${st.accounts.size < 12 ? '先创建 6~10 个各不相同的新账号（不同圈子、年龄、国家），' : '可以加 1~3 个新账号，'}再发 ${input.batch === 'small' ? '5~8' : input.batch === 'large' ? '14~20' : '8~14'} 条帖子（大部分是路人，少量回复/引用已有帖子，点赞转发若干）。认识的人如果有账号且此刻会上网，也可以发。${st.trends.length ? '' : '同时给出一份 10 条左右的热搜榜。'}`;
      break;
    case 'trends':
      task = '任务：更新热搜榜（10~12 条，热度从高到低）。按世界观和此刻的时间：有新闻、娱乐、生活、梗；和剧情里正在发生的事有关的标 story=true（只有剧情里真的发生、而且会被公众知道的事才能上热搜）。另外发 4~6 条热门话题下的帖子。';
      break;
    case 'topic':
      task = `任务：{{user}} 点进了话题 #${input.tag ?? ''}#。生成这个话题下 6~10 条不同立场、不同风格的帖子（可以新建账号），帖子 tags 里要有这个话题。`;
      break;
    case 'account': {
      const acc = input.account ? st.accounts.get(input.account) : undefined;
      task = `任务：{{user}} 打开了 ${acc ? `${acc.name}(${acc.id})` : '某个账号'} 的主页。补充这个账号过去发过的 3~6 条帖子（ago 从几小时到几天前），风格、语言要和账号一致${acc?.person ? '，内容符合这个人物的人设和剧情，别泄露 TA 不会公开说的事' : ''}。不要替别的账号发帖。`;
      break;
    }
    case 'react': {
      const p = input.post ? st.posts.get(input.post) : undefined;
      task = `任务：{{user}} 刚在广场发了${p?.replyTo ? '一条回复' : p?.quote ? '一条引用转发' : '一条帖子'}${p ? `：[${p.id}]「${p.text}」` : ''}。按 {{user}} 的粉丝数（${st.followers.size} 个真实关注者）和内容判断会有哪些反应：点赞、回复、转发、引用、关注 {{user}}。普通帖子通常只有零星互动，也可以没人理；内容有梗、有争议或和热点相关才会多。${p?.replyTo ? '被回复的人很可能会回。' : ''}关注了 {{user}} 的熟人可能会注意到。`;
      break;
    }
    case 'dm': {
      const acc = input.account ? st.accounts.get(input.account) : undefined;
      task = `任务：{{user}} 刚在广场私信了 ${acc ? `${acc.name}(${acc.id})` : '某个账号'}。判断对方会不会回、回什么（陌生人可能不回、警惕或很热情），用对方账号的语言和风格。只能用 sq.dm，actor 是 ${acc?.id ?? '对方'}。`;
      break;
    }
  }
  const dms = input.mode === 'dm' && input.account ? (st.dms.get(input.account) ?? []).slice(-10).map(e => `${e.actor === 'user' ? '{{user}}' : sqName(a, st, e.actor)}：${String(e.payload.text ?? '')}`) : [];

  const sections = [
    `【当前剧情时间】\n${describeNow(storyNow(a, chat), a, chat)}`,
    `【角色与世界设定摘录】\n${input.lore || '（无）'}`,
    ...(input.memory ? [`【长期记忆（只用来知道剧情走到哪；里面的私事路人不知道，只有公开发生过的事网上才可能有人聊）】\n${input.memory}`] : []),
    `【认识的人（可能有广场账号）】\n${people.join('\n') || '（暂无）'}`,
    `【{{user}} 的广场账号】\n${me ? `${me.name} @${me.handle}${me.bio ? `｜${me.bio}` : ''}｜粉丝 ${st.followers.size}｜关注 ${st.following.size}${me.public ? '｜认识的人知道这是 {{user}}' : '｜匿名，没人知道这是 {{user}}'}${me.locked ? '｜帖子受保护：只有关注者能看到和互动，不能被转发' : ''}${me.dmFrom === 'none' ? '｜关闭了私信' : me.dmFrom === 'following' ? '｜只接收 TA 关注的人的私信' : ''}` : '（未设置）'}`,
    `【用户构成】\n${foreign}（前提是这个世界观里真的有；没有就不要硬加）。`,
    `【平台氛围】\n${plat ? `${plat}（世界观不是现代的，就按这个世界里对应的地方来写，保留这种氛围。）` : '按世界观决定平台像什么：现代中文世界可以像微博 + 小红书 + 贴吧混在一起，外国背景更像 X，校园背景更像校园墙；同一个平台里不同圈子说话也不一样。'}\n网友性格要混着来：${ARCHETYPES}。每批里多数是普通路人，不要每条都在玩梗或抒情，也不要让某种性格占满评论区。`,
    `【已有账号】\n${accounts.join('\n') || '（还没有，需要创建）'}`,
  ];
  if (st.trends.length) sections.push(`【当前热搜】\n${st.trends.map((t, i) => `${i + 1}. #${t.tag}#  ${t.heat}  ${t.desc}`).join('\n')}`);
  if (recent.length) sections.push(`【最近的帖子】\n${recent.join('\n')}`);
  if (mine.length) sections.push(`【{{user}} 的帖子和收到的回复】\n${mine.join('\n')}`);
  if (dms.length) sections.push(`【私信记录】\n${dms.join('\n')}`);
  sections.push(`【最近剧情】\n${input.recentStory.map(m => `${m.speaker}：${m.text}`).join('\n') || '（无）'}`, task);
  const sub = (s: string) => s.replaceAll('{{user}}', input.userName).replaceAll('{{char}}', input.charName);
  const system = input.mode === 'dm' ? (input.live ? DM_RULES_LIVE : DM_RULES) : input.live ? RULES_LIVE : RULES;
  return { system: sub(system), user: sub(sections.join('\n\n')) };
}
