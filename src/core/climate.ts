/**
 * 城市和气候：天气只认“所在城市”，具体在哪儿（宿舍、咖啡店）不影响天气。
 * - 城市：剧情时间里写了就用；没写就从地点文字里找认识的城市名，或者“xx市 / xx县 / xx城”。
 * - 气候：常见城市内置一个大致的气候类型；不认识的城市（包括架空世界）默认温带，可以手动改。
 * 只求合理，不求真实：每个气候类型一张逐月平均气温和下雨概率的表。
 */
export type Zone = 'cold' | 'temperate' | 'subtropical' | 'south' | 'tropical' | 'plateau' | 'oceanic' | 'desert' | 'southern';

export interface ZoneInfo {
  label: string;
  /** 逐月日平均气温（°C） */
  avg: number[];
  /** 逐月下雨（或下雪）的概率 */
  rain: number[];
}

export const ZONES: Record<Zone, ZoneInfo> = {
  cold: { label: '寒温带（冬天很冷，例如哈尔滨）', avg: [-17, -12, -3, 8, 16, 21, 23, 21, 15, 6, -5, -14], rain: [0.12, 0.1, 0.15, 0.2, 0.3, 0.4, 0.5, 0.45, 0.3, 0.2, 0.15, 0.12] },
  temperate: { label: '温带（四季分明，例如北京）', avg: [-3, 0, 7, 15, 21, 25, 27, 26, 21, 13, 5, -1], rain: [0.08, 0.1, 0.15, 0.2, 0.25, 0.35, 0.5, 0.45, 0.3, 0.15, 0.1, 0.08] },
  subtropical: { label: '亚热带（湿润，有梅雨，例如上海）', avg: [5, 7, 11, 17, 22, 26, 30, 29, 25, 20, 14, 7], rain: [0.35, 0.4, 0.45, 0.45, 0.45, 0.55, 0.4, 0.4, 0.35, 0.25, 0.3, 0.3] },
  south: { label: '华南（冬天不冷，例如广州）', avg: [14, 15, 18, 22, 26, 28, 29, 29, 28, 25, 20, 15], rain: [0.2, 0.3, 0.4, 0.5, 0.6, 0.65, 0.6, 0.6, 0.45, 0.2, 0.15, 0.15] },
  tropical: { label: '热带（常年炎热，例如三亚、新加坡）', avg: [24, 25, 26, 28, 29, 29, 29, 28, 28, 27, 26, 24], rain: [0.3, 0.25, 0.3, 0.35, 0.5, 0.55, 0.55, 0.6, 0.6, 0.5, 0.4, 0.3] },
  plateau: { label: '高原（四季如春、昼夜温差大，例如昆明）', avg: [9, 11, 15, 18, 20, 20, 20, 20, 18, 16, 12, 9], rain: [0.1, 0.1, 0.1, 0.15, 0.3, 0.6, 0.7, 0.65, 0.5, 0.4, 0.2, 0.1] },
  oceanic: { label: '海洋性（凉爽多雨，例如伦敦）', avg: [5, 5, 7, 9, 13, 16, 18, 18, 15, 12, 8, 6], rain: [0.5, 0.4, 0.4, 0.4, 0.4, 0.35, 0.35, 0.4, 0.4, 0.5, 0.5, 0.5] },
  desert: { label: '干旱（很少下雨，例如迪拜）', avg: [19, 20, 23, 27, 31, 33, 35, 35, 33, 29, 25, 21], rain: [0.06, 0.06, 0.06, 0.03, 0.01, 0, 0, 0, 0, 0.01, 0.03, 0.06] },
  southern: { label: '南半球（季节相反，例如悉尼）', avg: [23, 23, 22, 19, 16, 13, 12, 14, 16, 19, 20, 22], rain: [0.35, 0.4, 0.4, 0.35, 0.35, 0.35, 0.3, 0.25, 0.25, 0.3, 0.35, 0.35] },
};

const CITIES: [Zone, string][] = [
  ['cold', '哈尔滨|长春|吉林|沈阳|齐齐哈尔|大庆|牡丹江|佳木斯|漠河|呼和浩特|包头|乌鲁木齐|莫斯科|圣彼得堡|赫尔辛基|斯德哥尔摩|奥斯陆|蒙特利尔|多伦多|渥太华'],
  ['temperate', '北京|天津|石家庄|太原|济南|青岛|郑州|西安|兰州|银川|西宁|大连|唐山|保定|烟台|威海|洛阳|开封|首尔|釜山|纽约|芝加哥|波士顿|华盛顿|柏林|慕尼黑|维也纳|布拉格|布达佩斯|华沙'],
  ['subtropical', '上海|杭州|南京|苏州|无锡|宁波|合肥|武汉|长沙|南昌|成都|重庆|贵阳|福州|温州|绍兴|扬州|镇江|常州|嘉兴|湖州|金华|桂林|东京|横滨|大阪|京都|名古屋|奈良|台北|台中'],
  ['south', '广州|深圳|东莞|佛山|珠海|中山|惠州|香港|澳门|南宁|海口|厦门|泉州|汕头|潮州|台南|高雄|冲绳|那霸|洛杉矶'],
  ['tropical', '三亚|新加坡|曼谷|普吉|吉隆坡|雅加达|巴厘|马尼拉|胡志明|河内|迈阿密|檀香山|夏威夷|马尔代夫'],
  ['plateau', '昆明|大理|丽江|香格里拉|拉萨|西双版纳'],
  ['oceanic', '伦敦|巴黎|阿姆斯特丹|都柏林|爱丁堡|布鲁塞尔|西雅图|温哥华|旧金山|哥本哈根'],
  ['desert', '迪拜|阿布扎比|开罗|多哈|利雅得|拉斯维加斯|吐鲁番|敦煌'],
  ['southern', '悉尼|墨尔本|布里斯班|珀斯|奥克兰|惠灵顿|布宜诺斯艾利斯|开普敦|圣保罗|里约'],
];
const CITY_RE = new RegExp(CITIES.map(([, s]) => s).join('|'));

/** 地点文字 → 城市（认不出来返回 undefined） */
export function cityOf(place?: string): string | undefined {
  const t = (place ?? '').trim();
  if (!t) return undefined;
  const known = CITY_RE.exec(t)?.[0];
  if (known) return known.replace(/市$/, '');
  const m = /^([一-龥]{1,6}?(?:市|县|州|府|镇|城))/.exec(t);
  return m?.[1];
}

/** 从世界观文字里猜气候（架空世界、不认识的城市用） */
const HINTS: [Zone, RegExp][] = [
  ['tropical', /热带|雨林|南洋|海岛|椰林|四季皆夏|终年炎热/],
  ['desert', /沙漠|大漠|戈壁|荒漠|西域|绿洲/],
  ['plateau', /高原|雪域|雪山脚下|四季如春/],
  ['cold', /极北|冰原|雪原|塞北|关外|苦寒|终年积雪|北境/],
  ['south', /岭南|闽南|粤|南疆|瘴/],
  ['subtropical', /江南|水乡|梅雨|烟雨|姑苏|苏杭|金陵|临安/],
  ['oceanic', /雾都|英伦|多雨的港口/],
  ['southern', /南半球/],
];
let worldText = '';
/** 宿主层给的世界观文字（世界书和角色卡摘录） */
export function setClimateText(t: string): void {
  worldText = t;
}

export function guessZone(text: string): Zone | undefined {
  // 看哪个词出现得最多
  let best: Zone | undefined;
  let n = 0;
  for (const [z, re] of HINTS) {
    const c = (text.match(new RegExp(re.source, 'g')) ?? []).length;
    if (c > n) {
      n = c;
      best = z;
    }
  }
  return best;
}

/** 城市 → 气候（手动设置的优先；认识的城市；城市名和世界观里的线索；都没有就温带） */
export function zoneOf(city: string | undefined, override?: Record<string, Zone>): { zone: Zone; guessed: boolean; why?: string } {
  const set = override?.[city ?? ''] ?? override?.['*'];
  if (set) return { zone: set, guessed: false };
  if (city) for (const [z, s] of CITIES) if (new RegExp(`^(?:${s})`).test(city)) return { zone: z, guessed: false };
  const fromName = city ? guessZone(city) : undefined;
  if (fromName) return { zone: fromName, guessed: true, why: '按城市名推测' };
  const fromWorld = worldText ? guessZone(worldText) : undefined;
  if (fromWorld) return { zone: fromWorld, guessed: true, why: '按世界书里的描写推测' };
  return { zone: 'temperate', guessed: true };
}
