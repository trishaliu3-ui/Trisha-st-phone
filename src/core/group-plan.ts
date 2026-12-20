/**
 * 任务 4.1：按世界观建群。
 * 真人的手机里，群是跟着“在哪上学 / 上班、住哪、参加什么”来的：国内学校有班级群、年级群、宿舍群；
 * 欧美寄宿学校走班制，有年级群、宿舍楼（House）群、课程小组、球队、社团，老师多用邮件；
 * 日本有班级 LINE、部活；公司有部门群、项目群；古代架空有同门、同窗。大群旁边常有小群。
 *
 * 这里只出“建议”：从世界书、角色卡、用户设定里认出这是哪种地方、有哪些具体的班级 / 宿舍 / 球队，
 * 给出群名、一句用途、建议拉谁（按人物一句话设定里的关键词），由用户在“发起群聊”里点了才建。
 * 不调用模型，不自动建群（建群只来自用户自己或正文里明确发生的事）。
 */
import type { WorldKind } from './world-style.ts';

export type GroupSetting = 'school-west' | 'school-cn' | 'college-cn' | 'school-jp' | 'office' | 'ancient' | 'plain';

export const SETTING_LABEL: Record<GroupSetting, string> = {
  'school-west': '欧美学校（走班制）',
  'school-cn': '国内中学',
  'college-cn': '国内大学',
  'school-jp': '日本学校',
  office: '公司',
  ancient: '古代 / 架空',
  plain: '日常',
};

export interface GroupIdea {
  /** 稳定的键（同一种群只出一条） */
  key: string;
  name: string;
  /** 大群（人多、多数潜水）还是小群（几个熟人） */
  big: boolean;
  /** 一句用途，显示在建议下面 */
  note: string;
  /** 设定里谁像这个群的人：一句话设定里有这些词就默认勾上 */
  keys: string[];
  /** 小群不拉老师、上司、长辈 */
  noElders?: boolean;
  /** 从世界书里认出的具体名字（不是套话） */
  fromLore?: boolean;
}

export interface PersonLike {
  id: string;
  name: string;
  summary?: string;
  aliases?: string[];
}

const count = (text: string, re: RegExp) => (text.match(re) ?? []).length;

/** 看设定文字像哪种地方（数线索，最多的那种） */
export function guessSetting(text: string, world: WorldKind): GroupSetting {
  if (world === 'ancient') return 'ancient';
  const school = count(text, /学校|班主任|同学|同桌|高中|初中|中学|宿舍|校园|学生|教室|老师|上课|下课|校服|school|student|class(?:mate)?|teacher|campus/gi);
  const college = count(text, /大学|大[一二三四]|学院|专业|辅导员|研究生|研[一二三]|课题组|实验室|室友|学长|学姐|university|college|freshman|sophomore|professor|dorm/gi);
  const jp = count(text, /日本|東京|东京|大阪|京都|部活|社团活动|先輩|前辈|後輩|学年|組|LINE|〜くん|ちゃん|さん/g);
  const office = count(text, /公司|上班|下班|同事|老板|部门|总监|经理|实习|职场|加班|工位|项目组|客户|入职|office|colleague|boss|intern/gi);
  if (world === 'western' && school + college >= 2 && school + college >= office) return 'school-west';
  if (jp >= 3 && school + college >= 2) return 'school-jp';
  const best = Math.max(school, college, office);
  if (best < 2) return 'plain';
  if (office === best && office > school + college / 2) return 'office';
  if (college >= 2 && college >= school * 0.6) return 'college-cn';
  if (school >= 2) return world === 'western' ? 'school-west' : 'school-cn';
  return office >= 2 ? 'office' : 'plain';
}

/** 至少出现几次才算（短词容易认错，出现两次以上才当真） */
function found(text: string, re: RegExp, min = 1, pick: (m: RegExpMatchArray) => string = m => m[0]): string[] {
  const tally = new Map<string, number>();
  for (const m of text.matchAll(re)) {
    const v = pick(m).replace(/\s+/g, ' ').trim();
    if (v) tally.set(v, (tally.get(v) ?? 0) + 1);
  }
  return [...tally.entries()].filter(([, n]) => n >= min).sort((a, b) => b[1] - a[1]).map(([v]) => v);
}

const CN_NUM = '一二三四五六七八九十';

/** 从设定里认出的具体地方：班级、年级、宿舍、球队社团、部门、宗门书院…… */
export function loreUnits(text: string) {
  const t = text.slice(0, 60_000);
  const classes = found(t, new RegExp(`([高初][一二三]|大[一二三四]|[1-9一二三四五六]年级)\\s*[（(]?\\s*(\\d{1,2}|[${CN_NUM}]{1,3})\\s*[)）]?\\s*班`, 'g'), 1, m => `${m[1]}（${m[2]}）班`);
  const jpClasses = found(t, /([1-3１-３])\s*年\s*([A-Za-zＡ-Ｚ1-9１-９])\s*組/g, 1, m => `${m[1]}年${m[2]}組`);
  const grades = found(t, /\b(Year|Grade)\s?(\d{1,2})\b/g, 1, m => `${m[1]} ${m[2]}`)
    .concat(found(t, /(Upper|Lower) Sixth/g, 1));
  const dorms = found(t, /([A-Za-z]?\d{3,4})\s*(宿舍|寝室)/g, 1, m => `${m[1]}${m[2]}`);
  const houses = found(t, /\b([A-Z][a-z]{2,14}) (House|Hall)\b/g, 1, m => `${m[1]} ${m[2]}`);
  const SPORTS = '篮球|足球|排球|网球|羽毛球|乒乓球|游泳|田径|棒球|橄榄球|冰球|曲棍球|长曲棍球|击剑|马术|赛艇|划船|辩论|话剧|戏剧|合唱|管弦乐|吹奏乐|摄影|文学|动漫|天文|电竞|舞蹈|美术|轻音|剑道|弓道|弓箭|机器人|模联|模拟联合国';
  const clubs = found(t, new RegExp(`(${SPORTS})(社|部|队|团)`, 'g'), 1);
  const enClubs = found(t, /\b(Lacrosse|Rowing|Crew|Rugby|Hockey|Soccer|Football|Basketball|Swim(?:ming)?|Tennis|Fencing|Debate|Drama|Choir|Orchestra|Chess|Robotics|Model UN)\s+(team|club|society|squad)\b/gi, 1, m => `${m[1]![0]!.toUpperCase()}${m[1]!.slice(1).toLowerCase()} ${m[2]!.toLowerCase()}`);
  const councils = found(t, /学生会|Student Council|学生自治会|生徒会/g, 1);
  const depts = found(t, /(市场|销售|技术|研发|人事|财务|设计|运营|产品|法务|行政|公关|策划|编辑|采编)(部|组)/g, 1);
  const projects = found(t, /[「“"《]?([\u4e00-\u9fa5A-Za-z0-9]{2,8})[」”"》]?\s*项目组/g, 1, m => `${m[1]}项目组`);
  const sects = found(t, /(?=([\u4e00-\u9fa5]{2})(宗|派|阁|山庄|书院|镖局|商会|学宫))/g, 2, m => `${m[1]}${m[2]}`)
    .filter(s => !/^(这个|那个|一个|什么|哪个|我们|他们|你们|本门|本宗|门派|宗门|帮派)/.test(s));
  return { classes, jpClasses, grades, dorms, houses, clubs: [...clubs, ...enClubs], councils, depts, projects, sects };
}

const ELDERS = /老师|班主任|教授|导师|辅导员|教练|校长|主任|Mr\.|Mrs\.|Ms\.|Dr\.|teacher|professor|coach|上司|老板|经理|总监|主管|领导|父亲|母亲|爸爸|妈妈|师父|师尊|长老|掌门|先生/i;

/** 这个人像不像长辈 / 老师 / 上司（小群不拉） */
export function isElder(p: PersonLike): boolean {
  return ELDERS.test(`${p.summary ?? ''}`.slice(0, 80));
}

function idea(key: string, name: string, big: boolean, note: string, keys: string[], extra: Partial<GroupIdea> = {}): GroupIdea {
  return { key, name, big, note, keys, ...extra };
}

/** 按地方给建议的群（认出具体名字的用具体名字，排在前面；没认出的给通用的） */
export function groupIdeas(setting: GroupSetting, text: string): GroupIdea[] {
  const u = loreUnits(text);
  const out: GroupIdea[] = [];
  const add = (x: GroupIdea) => {
    if (!out.some(o => o.key === x.key || o.name === x.name)) out.push(x);
  };
  const clubKeys = (c: string) => [c, c.replace(/(社|部|队|团|team|club|society|squad)$/i, ''), '队友', '社员', '部员', 'teammate'];
  switch (setting) {
    case 'school-cn': {
      const cls = u.classes[0];
      add(idea('class', cls ?? '班级群', true, '班主任和全班都在，发通知、交作业；大多数人潜水', [cls ?? '', '同班', '同学', '班长', '课代表', '班主任', '同桌'], { fromLore: !!cls }));
      add(idea('class-side', cls ? `${cls.replace(/（|）/g, '')}没有老师的群` : '班级小群（没有老师）', false, '同一个班、没拉老师的群，吐槽和八卦都在这', [cls ?? '', '同班', '同学', '同桌'], { noElders: true }));
      const dorm = u.dorms[0];
      add(idea('dorm', dorm ?? '宿舍群', false, '同寝室几个人，作息、外卖、谁没带钥匙', [dorm ?? '', '室友', '舍友', '同寝'], { noElders: true, fromLore: !!dorm }));
      const grade = cls?.match(/^[高初][一二三]/)?.[0];
      add(idea('grade', grade ? `${grade}年级群` : '年级群', true, '年级通知、考试安排，几乎没人说话', ['同年级', '年级', '同学']));
      for (const c of u.councils.slice(0, 1)) add(idea('council', c, false, '开会、排班、催材料', [c, '学生会', '部长', '主席', '干事'], { fromLore: true }));
      for (const c of u.clubs.slice(0, 3)) add(idea(`club:${c}`, c, false, '训练、比赛、活动安排', clubKeys(c), { fromLore: true }));
      break;
    }
    case 'college-cn': {
      const cls = u.classes[0];
      add(idea('major', cls ?? '专业班级群', true, '辅导员发通知、班委收材料，大多数人潜水', [cls ?? '', '同班', '同学', '同专业', '班长', '辅导员'], { fromLore: !!cls }));
      const dorm = u.dorms[0];
      add(idea('dorm', dorm ?? '寝室群', false, '同寝室几个人，作息、外卖、水电费', [dorm ?? '', '室友', '舍友', '同寝'], { noElders: true, fromLore: !!dorm }));
      add(idea('course', '课程群', true, '老师和助教发课件、布置作业，平时没人说话', ['同学', '助教', '教授', '老师']));
      add(idea('lab', '课题组', false, '导师和师兄师姐，开组会、交周报', ['导师', '课题组', '实验室', '师兄', '师姐', '师弟', '师妹']));
      for (const c of u.councils.slice(0, 1)) add(idea('council', c, false, '开会、排班、催材料', [c, '学生会', '部长', '主席', '干事'], { fromLore: true }));
      for (const c of u.clubs.slice(0, 3)) add(idea(`club:${c}`, c, false, '训练、比赛、活动安排', clubKeys(c), { fromLore: true }));
      break;
    }
    case 'school-west': {
      const grade = u.grades[0];
      add(idea('year', grade ? `${grade} group chat` : 'Year group chat', true, '同年级的大群：活动、八卦、找人借笔记；多数人潜水', [grade ?? '', '同年级', '同学', 'classmate']));
      const house = u.houses[0];
      add(idea('house', house ?? 'Dorm group chat', false, '同一栋宿舍楼（House）的人：熄灯、外出登记、周末去哪', [house ?? '', '室友', '舍友', '同宿舍', 'roommate', 'housemate'], { noElders: true, fromLore: !!house }));
      add(idea('study', 'Chem study group', false, '走班制同一门课的几个人：对答案、分组作业、考前互救', ['同学', '同组', 'lab partner', 'study']));
      for (const c of u.clubs.slice(0, 3)) add(idea(`club:${c}`, c, false, '训练、比赛、出发时间', clubKeys(c), { noElders: true, fromLore: true }));
      if (!u.clubs.length) add(idea('team', 'Team chat', false, '球队或社团：训练、比赛、出发时间', ['队友', '队长', 'teammate', 'captain']));
      add(idea('advisor', 'Advisor group', false, '导师带的几个学生（导师一般发邮件，群里是学生自己）', ['导师', 'advisor', 'tutor'], { noElders: true }));
      break;
    }
    case 'school-jp': {
      const cls = u.jpClasses[0];
      add(idea('class', cls ? `${cls} クラスLINE` : 'クラスLINE', true, '班级的 LINE 群：通知、文化祭分工，多数人潜水', [cls ?? '', '同班', '同学', 'クラスメイト'], { noElders: true, fromLore: !!cls }));
      for (const c of u.clubs.slice(0, 3)) add(idea(`club:${c}`, c, false, '部活：训练、比赛、前辈后辈', clubKeys(c).concat(['先輩', '後輩', '前辈', '后辈']), { fromLore: true }));
      if (!u.clubs.length) add(idea('club', '部活のグループ', false, '部活：训练、比赛、前辈后辈', ['部活', '先輩', '後輩', '前辈', '后辈', '部长']));
      for (const c of u.councils.slice(0, 1)) add(idea('council', c, false, '开会、活动筹备', [c, '会长', '书记'], { fromLore: true }));
      add(idea('friends', '放学后小群', false, '同班几个熟的，放学去哪、考试互相提醒', ['同班', '朋友', '幼驯染', '青梅竹马'], { noElders: true }));
      break;
    }
    case 'office': {
      const dept = u.depts[0];
      add(idea('dept', dept ? `${dept}工作群` : '部门工作群', true, '领导在，发通知、对进度；说话客气', [dept ?? '', '同事', '组长', '主管', '经理', '上司']));
      add(idea('dept-side', dept ? `${dept}（没有领导）` : '部门小群（没有领导）', false, '同组几个人，吐槽、点外卖、对口径', [dept ?? '', '同事', '同组', '搭档'], { noElders: true }));
      for (const p of u.projects.slice(0, 2)) add(idea(`proj:${p}`, p, false, '项目对接：需求、排期、催进度', [p, p.replace(/项目组$/, ''), '同事', '客户'], { fromLore: true }));
      add(idea('all', '公司全员群', true, '行政发通知、老板发红包，平时没人说话', ['同事', '公司']));
      add(idea('lunch', '午饭搭子', false, '几个关系好的同事，约饭、摸鱼', ['同事', '同期', '搭档'], { noElders: true }));
      break;
    }
    case 'ancient': {
      for (const s of u.sects.slice(0, 2)) {
        const school = /书院|学宫/.test(s);
        add(idea(`sect:${s}`, school ? `${s}同窗` : `${s}同门`, true, school ? '同窗的书信往来：功课、诗会、休沐去哪' : '同门的传书：门中消息、任务、比试', [s, s.slice(0, 2), school ? '同窗' : '同门', '师兄', '师姐', '师弟', '师妹', '弟子'], { fromLore: true }));
      }
      if (!u.sects.length) add(idea('sect', '同门传书', true, '同门的传书：门中消息、任务、比试', ['同门', '师兄', '师姐', '师弟', '师妹', '弟子']));
      add(idea('siblings', '师兄弟几个', false, '交好的几位同辈，私下的话、互相打掩护', ['师兄', '师姐', '师弟', '师妹', '同窗', '挚友', '知己'], { noElders: true }));
      add(idea('family', '府中家书', false, '家里人的往来书信', ['兄长', '长姐', '妹妹', '弟弟', '父亲', '母亲', '家人', '表哥', '表妹']));
      break;
    }
    case 'plain': {
      add(idea('friends', '朋友小群', false, '几个常一起玩的朋友：约饭、吐槽、发梗', ['朋友', '好友', '闺蜜', '兄弟', '发小', '青梅竹马']));
      add(idea('family', '家人群', true, '家里人：报平安、转发养生文章、过节发红包', ['家人', '哥哥', '姐姐', '弟弟', '妹妹', '表哥', '表姐', '父亲', '母亲', '爸爸', '妈妈']));
      break;
    }
  }
  // 认出来的宿舍、球队在别的地方也可能有（比如公司设定里写了篮球队）
  if (setting !== 'ancient') {
    for (const c of u.clubs.slice(0, 2)) add(idea(`club:${c}`, c, false, '训练、比赛、活动安排', clubKeys(c), { fromLore: true }));
  }
  // 具体名字的排前面，其余保持原来的顺序
  return out.filter(o => o.fromLore).concat(out.filter(o => !o.fromLore)).slice(0, 8);
}

/** 建议拉谁：一句话设定里有关键词的人；小群不拉老师上司长辈。只在可选的人里挑。 */
export function suggestMembers(x: GroupIdea, people: readonly PersonLike[]): string[] {
  const keys = x.keys.filter(k => k && k.length >= 2);
  return people
    .filter(p => {
      if (x.noElders && isElder(p)) return false;
      const text = `${p.summary ?? ''}`;
      return keys.some(k => text.toLowerCase().includes(k.toLowerCase()));
    })
    .map(p => p.id);
}

const norm = (s: string) => s.toLowerCase().replace(/[\s（）()【】「」·\-_]/g, '');

/** 已经有同名的群就不再建议（用户可能已经建了、或者正文里建了） */
export function freshIdeas(ideas: GroupIdea[], existingNames: readonly string[]): GroupIdea[] {
  const have = new Set(existingNames.map(norm));
  return ideas.filter(x => !have.has(norm(x.name)));
}

/** “从这个群拉个小群”：建议的群名和要拉的人（去掉老师上司长辈；群里人少于 3 个就不建议） */
export function sideGroup(bigName: string, members: readonly PersonLike[]): { name: string; members: string[] } | null {
  const peers = members.filter(p => !isElder(p)).map(p => p.id);
  if (members.length < 3 || peers.length < 2) return null;
  const base = bigName.replace(/群$|group chat$/i, '').trim() || bigName;
  return { name: `${base}小群`.slice(0, 40), members: peers };
}
