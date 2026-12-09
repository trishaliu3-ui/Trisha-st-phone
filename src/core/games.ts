/**
 * 小游戏：五子棋（程序下棋，模型只负责聊天）、真心话大冒险、你说我猜、海龟汤、成语接龙 / 飞花令。
 * 进行中的对局存在存档的 games 里（不算剧情）；结束后记一条 game.result，提供给正文。
 */
import { isEventEffective, newId, type ChatView } from './archive.ts';
import { pushEvent, type ApplyContext, type OpResult } from './apply.ts';
import { PROTOCOL_VERSION, type Archive, type GameKind, type GameSession, type Person } from './types.ts';
import { layered } from './layers.ts';
import { GUARD_BUDGET, personGuard } from './style.ts';
import { displayName } from './views.ts';

export const GAME_INFO: Record<GameKind, { name: string; desc: string }> = {
  gomoku: { name: '五子棋', desc: '15×15 的棋盘，先连成五子的一方获胜。' },
  truth: { name: '真心话大冒险', desc: '轮流选真心话或大冒险。' },
  guess: { name: '你说我猜', desc: '一个人描述，另一个人猜词。' },
  soup: { name: '海龟汤', desc: '听一个离奇的故事，只能问“是不是”，猜出真相。' },
  chain: { name: '接龙 / 飞花令', desc: '成语接龙，或者轮流说带同一个字的诗句。' },
};

export type Tier = 'daily' | 'flirty' | 'adult';
export const TIER_LABEL: Record<Tier, string> = { daily: '日常', flirty: '暧昧', adult: '成人' };
export const LING_ZI = ['月', '花', '春', '风', '雨', '山', '水', '酒', '雪', '夜', '云', '人'];

/** 游戏里人物说的那一小句：去掉旁白，太长截断 */
export function gameSay(v: unknown): string {
  const t = String(v ?? '').replace(/[（(][^）)]{0,20}[）)]/g, '').replace(/\*[^*]{0,30}\*/g, '').trim();
  return t.length > 60 ? `${t.slice(0, 60)}…` : t;
}

/** 你说我猜：提示里不能直接说出谜底 */
export function hintLeaks(hint: string, word: string): boolean {
  const w = word.trim();
  return !!w && hint.includes(w);
}

/** 你说我猜：判定猜中（包含谜底，或者谜底包含较长的猜测） */
export function guessHit(guess: string, word: string): boolean {
  const g = guess.trim();
  const w = word.trim();
  if (!g || !w) return false;
  return g.includes(w) || (w.includes(g) && g.length >= Math.max(2, w.length - 1));
}

// ---------- 五子棋 ----------

export const N = 15;
export type Board = number[]; // 0 空，1 玩家（黑），2 TA（白）

export function emptyBoard(): Board {
  return Array(N * N).fill(0);
}

const DIRS = [
  [1, 0],
  [0, 1],
  [1, 1],
  [1, -1],
];

/** 这一步落下后是否连成五子 */
export function isWin(b: Board, idx: number): boolean {
  const who = b[idx];
  if (!who) return false;
  const x0 = idx % N;
  const y0 = Math.floor(idx / N);
  for (const [dx, dy] of DIRS) {
    let n = 1;
    for (const s of [1, -1]) {
      let x = x0 + dx! * s;
      let y = y0 + dy! * s;
      while (x >= 0 && y >= 0 && x < N && y < N && b[y * N + x] === who) {
        n++;
        x += dx! * s;
        y += dy! * s;
      }
    }
    if (n >= 5) return true;
  }
  return false;
}

/** 某个点对某一方的价值：看四个方向能连多长、两端是否被堵 */
function lineScore(b: Board, idx: number, who: number): number {
  const x0 = idx % N;
  const y0 = Math.floor(idx / N);
  let total = 0;
  for (const [dx, dy] of DIRS) {
    let n = 1;
    let open = 0;
    for (const s of [1, -1]) {
      let x = x0 + dx! * s;
      let y = y0 + dy! * s;
      while (x >= 0 && y >= 0 && x < N && y < N && b[y * N + x] === who) {
        n++;
        x += dx! * s;
        y += dy! * s;
      }
      if (x >= 0 && y >= 0 && x < N && y < N && b[y * N + x] === 0) open++;
    }
    if (n >= 5) total += 1_000_000;
    else if (n === 4) total += open === 2 ? 100_000 : open === 1 ? 10_000 : 0;
    else if (n === 3) total += open === 2 ? 5_000 : open === 1 ? 500 : 0;
    else if (n === 2) total += open === 2 ? 200 : open === 1 ? 50 : 0;
    else total += open * 5;
  }
  return total;
}

/**
 * TA 下一步。level：1 随意（会漏看威胁，偶尔让棋），2 正常，3 认真（进攻防守都看）。
 * rnd 由调用方给（测试时可以固定）。
 */
export function aiMove(b: Board, level: 1 | 2 | 3, rnd: () => number = Math.random): number {
  if (b.every(v => v === 0)) return Math.floor(N / 2) * N + Math.floor(N / 2);
  const cands: { i: number; s: number }[] = [];
  for (let i = 0; i < N * N; i++) {
    if (b[i]) continue;
    const x = i % N;
    const y = Math.floor(i / N);
    let near = false;
    for (let dy = -2; dy <= 2 && !near; dy++) for (let dx = -2; dx <= 2 && !near; dx++) if (b[(y + dy) * N + (x + dx)] && x + dx >= 0 && x + dx < N && y + dy >= 0 && y + dy < N) near = true;
    if (!near) continue;
    const atk = lineScore(b, i, 2);
    const def = lineScore(b, i, 1);
    const s = level === 3 ? atk * 1.1 + def : level === 2 ? atk + def * 0.8 : atk * 0.6 + def * 0.35;
    cands.push({ i, s: s * (1 + (rnd() - 0.5) * (level === 1 ? 0.9 : level === 2 ? 0.3 : 0.08)) });
  }
  cands.sort((x, y) => y.s - x.s);
  // 随意模式：偶尔不选最好的那步
  const pick = level === 1 && cands.length > 2 && rnd() < 0.35 ? cands[1 + Math.floor(rnd() * Math.min(3, cands.length - 1))]! : cands[0]!;
  return pick.i;
}

/** 玩家（黑）现在有多危险：最好的一步能拿到的分数；≥ 10000 说明有冲四或活三以上 */
export function userThreat(b: Board): number {
  let best = 0;
  for (let i = 0; i < N * N; i++) if (!b[i]) best = Math.max(best, lineScore(b, i, 1));
  return best;
}

/** 按人设猜 TA 下棋的认真程度 */
export function levelFor(p: Person | undefined): 1 | 2 | 3 {
  const t = `${p?.summary ?? ''}${p?.speechStyle ?? ''}`;
  if (/好胜|要强|学霸|聪明|冷静|理性|天才|竞技|棋/.test(t)) return 3;
  if (/温柔|随和|宠|让着|笨拙|迷糊|天然/.test(t)) return 1;
  return 2;
}

// ---------- 接龙 / 飞花令的检查 ----------

export function chainOk(mode: 'idiom' | 'poem', prev: string | undefined, next: string, key?: string): string | null {
  const t = next.trim();
  if (!t) return '说点什么吧';
  if (mode === 'idiom') {
    if (!/^[一-龥]{4}$/.test(t)) return '成语要四个字';
    if (prev && t[0] !== prev[prev.length - 1]) return `要用「${prev[prev.length - 1]}」开头`;
    return null;
  }
  if (key && !t.includes(key)) return `句子里要有「${key}」字`;
  if (t.length < 4) return '句子太短了';
  return null;
}

// ---------- 存档里的对局 ----------

export function gameOf(a: Archive, id: string): GameSession | undefined {
  return a.games?.find(g => g.id === id);
}

export function newGame(a: Archive, kind: GameKind, withId: string, state: Record<string, unknown>): GameSession {
  a.games ??= [];
  const g: GameSession = { id: newId('gm'), kind, with: withId, state, log: [], created: Date.now() };
  a.games.unshift(g);
  a.games = a.games.slice(0, 30);
  return g;
}

/** 对局结束：记一条结果，提供给正文 */
export function userGameResult(a: Archive, ctx: ApplyContext, opId: string, g: GameSession, result: string, highlight = ''): OpResult {
  if (a.ops[opId]) return { ok: true, eventId: a.ops[opId]!, duplicate: true };
  g.over = result;
  const e = pushEvent(a, ctx, { type: 'game.result', origin: 'user', actor: 'user', payload: { game: g.id, kind: g.kind, with: g.with, result: result.slice(0, 80), ...(highlight ? { highlight: highlight.slice(0, 200) } : {}) }, opId });
  return { ok: true, eventId: e.id, duplicate: false };
}

// ---------- 模型的提示词 ----------

const GAME_RULES = layered(
  '游园会',
  `你在“小手机”的小游戏里扮演一个人物，和{{user}}在手机上一起玩。只输出一个 JSON 对象，不要其他文字。`,
  `- 现在在玩游戏，注意力在游戏上：认真出招、想赢、会着急、会耍赖、会嘲讽或者夸对方一句，像真的在玩。不要把游戏聊成谈情说爱，也不要每句都在撩。
- 出招和说话分开：格式里的出招字段（猜的词、提示、判定、题目）必须照游戏规则来；say 只是边玩边说的一小句，可以不说。
- 性格决定玩法：好胜的较真、怕输的耍赖、闷的话少、爱闹的话多。和{{user}}的关系决定分寸：刚认识的客气，熟了才会损人。
- 尺度按这局选的来：日常就是普通朋友能问的；暧昧可以试探好感、聊喜欢的类型；成人可以直接问经验、偏好、尺度。这个人物愿不愿意接、怎么接，按人设和你们的关系决定，可以拒答、反问、喝酒（认罚）。
- 不借游戏说出剧情里还没揭晓的秘密。`,
);

function recentDm(a: Archive, chat: ChatView, pid: string): string {
  const lines = a.events
    .filter(e => e.type === 'dm.send' && !e.payload.group && (e.actor === pid || e.payload.to === pid) && isEventEffective(a, e, chat))
    .slice(-3)
    .map(e => `${e.actor === 'user' ? '{{user}}' : 'TA'}：${String(e.payload.text ?? '').slice(0, 40)}`);
  return lines.join('\n') || '（最近没聊什么）';
}

export function buildGamePrompt(a: Archive, chat: ChatView, g: GameSession, task: string, format: string, names: { user: string; char: string }): { system: string; user: string } {
  const p = a.people[g.with];
  const user = [
    `【你扮演的人物】\n${p ? `${displayName(a, p.id)}：${p.summary}${p.speechStyle ? `｜说话风格：${p.speechStyle}` : ''}${personGuard(a, chat, p, { budget: GUARD_BUDGET.focus })}` : '（未知）'}`,
    `【你们平时怎么说话（只看语气，别接着聊）】\n${recentDm(a, chat, g.with)}`,
    ...(g.state.tier ? [`【这局的尺度】${TIER_LABEL[g.state.tier as Tier] ?? '日常'}`] : []),
    `【这局${GAME_INFO[g.kind].name}到现在】\n${g.log.slice(-16).map(l => `${l.who === 'user' ? '{{user}}' : 'TA'}：${l.text}`).join('\n') || '（刚开始）'}`,
    `任务：${task}`,
    `输出格式：${format}`,
  ].join('\n\n');
  const sub = (s: string) => s.replaceAll('{{user}}', names.user).replaceAll('{{char}}', names.char);
  return { system: sub(GAME_RULES), user: sub(user) };
}

export const _v = PROTOCOL_VERSION;
