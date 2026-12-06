/**
 * 小游戏：五子棋（程序下棋，模型只负责聊天）、真心话大冒险、你说我猜、海龟汤、成语接龙 / 飞花令。
 * 进行中的对局存在存档的 games 里（不算剧情）；结束后记一条 game.result，提供给正文。
 */
import { isEventEffective, newId, type ChatView } from './archive.ts';
import { pushEvent, type ApplyContext, type OpResult } from './apply.ts';
import { PROTOCOL_VERSION, type Archive, type GameKind, type GameSession, type Person } from './types.ts';
import { personNotes, SHARED_RULES } from './style.ts';
import { displayName } from './views.ts';

export const GAME_INFO: Record<GameKind, { name: string; desc: string }> = {
  gomoku: { name: '五子棋', desc: '15×15 棋盘，先连成五子的赢。TA 按性格下：好胜的会认真，温柔的可能让你。' },
  truth: { name: '真心话大冒险', desc: '轮流问真心话或出大冒险，问题按你们现在的关系来，不越界。' },
  guess: { name: '你说我猜', desc: '一方用文字描述一个词，另一方来猜。' },
  soup: { name: '海龟汤', desc: 'TA 出一碗“汤”（一个离奇的故事），你只能问是 / 不是的问题，猜出真相。' },
  chain: { name: '接龙 / 飞花令', desc: '成语接龙：首字接上一个的尾字；飞花令：轮流说含有同一个字的诗句。' },
};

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

const GAME_RULES = `你在“小手机”的小游戏里扮演一个人物，和{{user}}在手机上一起玩。只输出一个 JSON 对象，不要其他文字。

${SHARED_RULES}

游戏里的额外要求：
- 你就是这个人物本人，用 TA 平时在手机上打字的方式说话，一两句就好。
- 游戏是轻松的事：不要借游戏突然表白、逼问、说出剧情里还没揭晓的秘密；真心话也只说这个人此刻愿意、也能说的程度，可以回避、开玩笑、反问。
- 问题、大冒险和你出的题，都要和两人现在的关系相符，不要越界、不要涉及露骨内容。`;

function recentDm(a: Archive, chat: ChatView, pid: string): string {
  const lines = a.events
    .filter(e => e.type === 'dm.send' && !e.payload.group && (e.actor === pid || e.payload.to === pid) && isEventEffective(a, e, chat))
    .slice(-8)
    .map(e => `${e.actor === 'user' ? '{{user}}' : 'TA'}：${String(e.payload.text ?? '').slice(0, 60)}`);
  return lines.join('\n') || '（最近没聊什么）';
}

export function buildGamePrompt(a: Archive, chat: ChatView, g: GameSession, task: string, format: string, names: { user: string; char: string }): { system: string; user: string } {
  const p = a.people[g.with];
  const user = [
    `【你扮演的人物】\n${p ? `${displayName(a, p.id)}：${p.summary}${p.speechStyle ? `｜说话风格：${p.speechStyle}` : ''}${personNotes(p)}` : '（未知）'}`,
    `【你们最近的聊天】\n${recentDm(a, chat, g.with)}`,
    `【这局${GAME_INFO[g.kind].name}到现在】\n${g.log.slice(-16).map(l => `${l.who === 'user' ? '{{user}}' : 'TA'}：${l.text}`).join('\n') || '（刚开始）'}`,
    `任务：${task}`,
    `输出格式：${format}`,
  ].join('\n\n');
  const sub = (s: string) => s.replaceAll('{{user}}', names.user).replaceAll('{{char}}', names.char);
  return { system: sub(GAME_RULES), user: sub(user) };
}

export const _v = PROTOCOL_VERSION;
