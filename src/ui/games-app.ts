import { ask as askUser } from './confirm.ts';
import { openShare } from './chat-view.ts';
import { appTitle } from './apps.ts';
/**
 * 游园会：五子棋、真心话大冒险、你说我猜、海龟汤、接龙 / 飞花令。
 * 对局页像真的坐在对面玩：上面是 TA（头像、关系、在干嘛、漫画气泡），中间是桌面（棋盘、牌、词卡、汤、卷轴），下面是你。
 * 题目优先从内置题库和你导入的题库里抽，模型只负责 TA 怎么接、怎么判。
 */
import { aiMove, userThreat, chainOk, emptyBoard, GAME_INFO, gameSay, guessHit, hintLeaks, isWin, levelFor, LING_ZI, N, TIER_LABEL, type Board, type Tier } from '../core/games.ts';
import { DARE, drawCard, emptyBank, parseLines, parseSoups, pickSoup, randomWord, SOUPS, TRUTH, WORDS, type GameBank, type Soup } from '../core/game-bank.ts';
import type { Archive, GameKind, GameSession } from '../core/types.ts';
import { displayName } from '../core/views.ts';
import { saveSettings } from '../host/st.ts';
import { h, icon } from './dom.ts';
import type { Phone, View, ViewFactory } from './phone.ts';
import { nav, nn, pav } from './social-views.ts';
import { pickPerson } from './chat-view.ts';
import { deleteChooser } from './delete-menu.ts';
import { storyGames } from '../core/story-media.ts';

const KINDS: GameKind[] = ['gomoku', 'truth', 'guess', 'soup', 'chain'];
const GLYPH: Record<GameKind, Parameters<typeof icon>[0]> = { gomoku: 'grid', truth: 'heart2', guess: 'chat', soup: 'search', chain: 'link' };
/** TA 在桌边的样子：平时 / 在想 */
const POSE: Record<GameKind, [string, string]> = {
  gomoku: ['盯着棋盘', '捏着棋子在想'],
  truth: ['洗着牌', '在想怎么说'],
  guess: ['举着词卡', '皱着眉在想'],
  soup: ['端着汤碗看你', '翻了翻汤底'],
  chain: ['翻着诗集', '在想下一句'],
};

/** 新开一局的初始状态 */
function initState(s: Archive, kind: GameKind, who: string): Record<string, unknown> {
  return kind === 'gomoku' ? { board: emptyBoard(), level: levelFor(s.people[who]), moves: 0, hist: [] } : kind === 'chain' ? { mode: 'idiom', last: '', key: '月', words: [] } : kind === 'truth' ? { tier: 'daily', used: [] } : {};
}

function bankOf(phone: Phone): GameBank {
  const b = (phone.settings.gameBank ??= emptyBank());
  b.truth ??= { daily: [], flirty: [], adult: [] };
  b.dare ??= { daily: [], flirty: [], adult: [] };
  b.words ??= [];
  b.soups ??= [];
  return b;
}

/** 直接和某人开一局（点开 TA 答应了的邀请卡片时用） */
export async function startGameWith(phone: Phone, kind: GameKind, who: string): Promise<void> {
  const s = phone.app.state;
  if (!s || !GAME_INFO[kind]) return;
  const going = (s.games ?? []).find(g => !g.over && g.kind === kind && g.with === who);
  if (going) return void phone.activePane.push(gameView(going.id));
  const r = await phone.app.startGame(kind, who, initState(s, kind, who));
  if (!r.ok) return phone.toast(r.reason);
  phone.activePane.push(gameView(r.eventId));
}

export function gamesApp(phone: Phone): View {
  const pane = phone.creating;
  const app = phone.app;
  const body = h('div', { class: 'sp-app-body sp-gm' });
  const el = h('div', { class: 'sp-app-screen' }, nav(phone, appTitle('games'), h('button', { class: 'sp-nav-text', onclick: () => pane.push(bankView) }, '题库')), body);
  const start = async (kind: GameKind) => {
    const s = app.state;
    if (!s) return;
    const people = Object.values(s.people)
      .filter(p => s.contacts[p.id] && !p.status)
      .map(p => ({ id: p.id, name: s.contacts[p.id]?.remark || p.name }));
    if (!people.length) return phone.toast('还没有联系人');
    const who = await pickPerson(phone, `和谁玩${GAME_INFO[kind].name}？`, people);
    if (!who) return;
    const how = await pickPerson(phone, `和 ${people.find(p => p.id === who)?.name ?? ''} 玩${GAME_INFO[kind].name}`, [
      { id: 'now', name: '直接开一局' },
      { id: 'ask', name: '先发消息问问 TA 来不来' },
    ]);
    if (!how) return;
    if (how === 'ask') {
      const r = await app.sendShare({ dm: who }, { source: 'game', title: `来玩${GAME_INFO[kind].name}吗？`, desc: GAME_INFO[kind].desc, ref: `invite:${kind}` });
      return phone.toast(r.ok ? '发过去了，等 TA 回你；TA 答应了就回来开一局' : r.reason ?? '没发出去');
    }
    const r = await app.startGame(kind, who, initState(s, kind, who));
    if (!r.ok) return phone.toast(r.reason);
    pane.push(gameView(r.eventId));
  };
  const render = () => {
    const s = app.state;
    if (!s) return body.replaceChildren(h('div', { class: 'sp-empty' }, '先在酒馆里打开一个聊天'));
    const going = (s.games ?? []).filter(g => !g.over);
    const done = (s.games ?? []).filter(g => g.over).slice(0, 8);
    // 正文里写到的对局（跟着剧情走）
    const told = storyGames(s, app.chat()).slice(0, 8);
    body.replaceChildren(
      ...nn(
        going.length ? h('div', { class: 'sp-section-title' }, '进行中') : null,
        ...going.map(g =>
          h(
            'div',
            { class: 'sp-gm-row' },
            h('button', { class: 'sp-gm-row-main', onclick: () => pane.push(gameView(g.id)) }, pav(s, g.with, 36), h('span', null, h('b', null, GAME_INFO[g.kind].name), h('small', null, `和 ${displayName(s, g.with)}`))),
            h('button', { class: 'sp-mini-btn', onclick: async () => (await askUser(`不玩这局${GAME_INFO[g.kind].name}了？`)) && void app.deleteGame(g.id) }, '删除'),
          ),
        ),
        h('div', { class: 'sp-section-title' }, '开一局'),
        h(
          'div',
          { class: 'sp-gm-grid' },
          KINDS.map(k => h('button', { class: `sp-gm-card sp-gm-card-${k}`, onclick: () => void start(k) }, h('span', { class: 'sp-gm-ic' }, icon(GLYPH[k], 22)), h('b', null, GAME_INFO[k].name), h('small', null, GAME_INFO[k].desc))),
        ),
        done.length || told.length ? h('div', { class: 'sp-section-title' }, '最近') : null,
        ...told.map(g =>
          h(
            'div',
            { class: 'sp-gm-row sp-gm-done' },
            pav(s, g.with, 30),
            h('span', null, h('b', null, `${g.name} · ${displayName(s, g.with)}`, h('span', { class: 'sp-story-tag', title: '正文里写到的对局，手机里也记上了；不对的话点“删除”，选“当没发生过”' }, '正文里')), h('small', null, g.result.replaceAll('{{user}}', '你'))),
            h('button', { class: 'sp-mini-btn', onclick: () => void deleteChooser(phone, { eventId: g.id, what: '这局的结果（正文里写到的）' }) }, '删除'),
          ),
        ),
        ...done.map(g => h('div', { class: 'sp-gm-row sp-gm-done' }, pav(s, g.with, 30), h('span', null, h('b', null, `${GAME_INFO[g.kind].name} · ${displayName(s, g.with)}`), h('small', null, (g.over ?? '').replaceAll('{{user}}', '你'))), h('button', { class: 'sp-mini-btn', onclick: () => void app.deleteGame(g.id) }, '删除'))),
      ),
    );
  };
  render();
  return { el, update: render };
}

// ---------- 对局页 ----------

function gameView(id: string): ViewFactory {
  return (phone: Phone): View => {
    const app = phone.app;
    const pane = phone.creating;
    const g0 = app.state?.games?.find(g => g.id === id);
    const kind0 = g0?.kind ?? 'gomoku';
    const title = h('div', { class: 'sp-nav-title' }, GAME_INFO[kind0].name);
    const quit = h('button', {
      class: 'sp-nav-text',
      onclick: async () => {
        const g = game();
        if (!g) return;
        if (g.over) return void app.deleteGame(id).then(() => phone.backFn(pane)());
        if ((await askUser('这局不玩了？会记成“中途不玩了”。'))) finish('中途不玩了');
      },
    }, '结束');
    const stage = h('div', { class: 'sp-gm-stage' });
    const table = h('div', { class: 'sp-gm-table' });
    const acts = h('div', { class: 'sp-gm-actbox' });
    const hist = h('details', { class: 'sp-gm-hist' });
    const body = h('div', { class: 'sp-app-body sp-gm-play' }, stage, table, acts, hist);
    const bar = h('div', { class: 'sp-gm-bar' });
    const el = h('div', { class: `sp-app-screen sp-gm-screen sp-gm-k-${kind0}` }, nav(phone, title, quit), body, bar);
    let busy = false;
    const game = () => app.state?.games?.find(g => g.id === id);
    const say = async (who: string, text: string): Promise<void> => {
      if (text.trim()) await app.gameUpdate(id, g => g.log.push({ who, text: text.slice(0, 400) }));
    };
    /** 人物边玩边说的那一小句 */
    const chat = (v: unknown) => say('char', gameSay(v));
    /** 请人物出招；拿到 JSON 后交给 then */
    const ask = async (task: string, format: string, then: (j: Record<string, unknown>) => Promise<unknown> | void) => {
      if (busy) return;
      busy = true;
      render();
      const j = await app.gameAsk(id, task, format);
      busy = false;
      if (typeof j === 'string') {
        phone.toast(j);
        return render();
      }
      await then(j);
      render();
    };
    const input = h('input', { class: 'sp-input', placeholder: '' }) as HTMLInputElement;
    const sendBtn = h('button', { class: 'sp-send', 'aria-label': '发送' }, icon('send', 18));
    let onSend: ((t: string) => void) | null = null;
    const submit = () => {
      const t = input.value.trim();
      if (!t || !onSend || busy) return;
      input.value = '';
      onSend(t);
    };
    sendBtn.addEventListener('click', submit);
    input.addEventListener('keydown', e => e.key === 'Enter' && !e.isComposing && e.keyCode !== 229 && submit());
    const finish = (result: string, highlight = '') => void app.endGame(id, result, highlight).then(r => !r.ok && phone.toast(r.reason));
    /** 再来一局：同一个人、同一个游戏 */
    const again = async () => {
      const g = game();
      const s = app.state;
      if (!g || !s) return;
      const r = await app.startGame(g.kind, g.with, initState(s, g.kind, g.with));
      if (!r.ok) return phone.toast(r.reason);
      pane.pop();
      pane.push(gameView(r.eventId));
    };

    /** 上方：TA 坐在对面 */
    const drawStage = (g: GameSession, s: Archive, pose: string) => {
      const p = s.people[g.with];
      const rel = s.stages?.[g.with]?.text || s.stages?.[`${g.with}@mem`]?.text || '';
      const lastChar = [...g.log].reverse().find(l => l.who !== 'user');
      const lastMe = [...g.log].reverse().find(l => l.who === 'user');
      const lastIsMe = g.log.at(-1)?.who === 'user';
      stage.replaceChildren(
        ...nn(
        h(
          'div',
          { class: 'sp-gm-opp' },
          h('div', { class: `sp-gm-face${busy ? ' sp-thinking' : ''}` }, pav(s, g.with, 58), h('span', { class: 'sp-gm-prop' }, icon(GLYPH[g.kind], 14))),
          h('div', { class: 'sp-gm-who' }, h('b', null, displayName(s, g.with)), rel ? h('small', null, rel.slice(0, 24)) : p?.summary ? h('small', null, p.summary.slice(0, 20)) : null, h('i', null, busy ? POSE[g.kind][1] : pose)),
        ),
        busy ? h('div', { class: 'sp-gm-say sp-busy' }, h('span', { class: 'sp-typing-dots' }, h('i'), h('i'), h('i'))) : lastChar && !lastIsMe ? h('div', { class: 'sp-gm-say' }, lastChar.text) : lastChar ? h('div', { class: 'sp-gm-say sp-old' }, lastChar.text) : null,
        lastMe && lastIsMe ? h('div', { class: 'sp-gm-mysay' }, lastMe.text) : null,
        ),
      );
    };
    const drawHist = (g: GameSession, s: Archive) => {
      const open = hist.open;
      hist.replaceChildren(
        h('summary', null, `记录（${g.log.length}）`),
        ...g.log.slice(-40).map(l => h('div', { class: `sp-gm-line${l.who === 'user' ? ' sp-mine' : ''}` }, h('b', null, l.who === 'user' ? '你' : displayName(s, g.with)), l.text)),
      );
      hist.open = open;
      hist.classList.toggle('sp-hidden', !g.log.length);
    };
    const btn = (label: string, f: () => void, cls = 'sp-btn-small') => h('button', { class: cls, disabled: busy, onclick: f }, label);
    const actions = (...btns: [string, () => void][]) => h('div', { class: 'sp-gm-acts' }, btns.map(([l, f]) => btn(l, f)));
    const withInput = (ph: string, fn: (t: string) => void) => {
      input.placeholder = ph;
      onSend = fn;
      bar.replaceChildren(h('div', { class: 'sp-composer' }, input, sendBtn));
    };
    const overCard = (g: GameSession) =>
      h(
        'div',
        { class: 'sp-gm-result' },
        h('small', null, '这局结束'),
        h('b', null, (g.over ?? '').replaceAll('{{user}}', '你')),
        h(
          'div',
          { class: 'sp-gm-acts' },
          btn('再来一局', () => void again()),
          h('button', { class: 'sp-btn-plain', onclick: () => openShare(phone, { source: 'game', title: `和${displayName(app.state!, g.with)}玩${GAME_INFO[g.kind]?.name ?? '小游戏'}`, desc: (g.over ?? '').replaceAll('{{user}}', '我') }) }, '分享战绩'),
          h('button', { class: 'sp-btn-plain', onclick: () => phone.backFn(pane)() }, '不玩了'),
        ),
      );

    const render = () => {
      const g = game();
      if (!g) return body.replaceChildren(h('div', { class: 'sp-empty' }, '对局不存在'));
      const s = app.state!;
      const name = displayName(s, g.with);
      const st = g.state;
      const bank = bankOf(phone);
      bar.replaceChildren();
      onSend = null;
      quit.textContent = g.over ? '删除' : '结束';
      let pose = POSE[g.kind][0];
      drawHist(g, s);
      acts.replaceChildren();
      const tierChips = () =>
        h(
          'div',
          { class: 'sp-gm-acts sp-gm-tier' },
          h('span', { class: 'sp-gm-label' }, '尺度'),
          (Object.keys(TIER_LABEL) as Tier[]).map(t => h('button', { class: `sp-chip${(st.tier ?? 'daily') === t ? ' sp-on' : ''}`, disabled: !!g.over, onclick: () => void app.gameUpdate(id, x => (x.state.tier = t)) }, TIER_LABEL[t])),
        );

      switch (g.kind) {
        case 'gomoku': {
          const b = st.board as Board;
          const lastAi = Number(st.lastAi ?? -1);
          const moves = Number(st.moves ?? 0);
          const place = async (i: number) => {
            if (busy || g.over || b[i]) return;
            const nb = [...b];
            nb[i] = 1;
            const mv = moves + 1;
            const hs = [...((st.hist as number[]) ?? []), i];
            if (isWin(nb, i)) {
              await app.gameUpdate(id, x => Object.assign(x.state, { board: nb, moves: mv, hist: hs }));
              finish(`{{user}} 赢了（${mv} 手）`);
              return ask('{{user}} 刚刚赢了这局五子棋。按你的性格说一句（服气、不服、要再来一局都行）。', '{"say":"…"}', j => chat(j.say));
            }
            // 认真程度由人设定；快被连成的时候谁都会认真起来
            const base = Number(st.level) as 1 | 2 | 3;
            const ai = aiMove(nb, userThreat(nb) >= 5_000 ? Math.max(2, base) as 2 | 3 : base);
            nb[ai] = 2;
            await app.gameUpdate(id, x => Object.assign(x.state, { board: nb, moves: mv, lastAi: ai, hist: [...hs, ai] }));
            if (isWin(nb, ai)) {
              finish(`${name} 赢了（${mv} 手）`);
              return ask('你刚刚赢了这局五子棋。按你的性格说一句。', '{"say":"…"}', j => chat(j.say));
            }
            if (nb.every(v => v)) return finish('平局');
            // 下棋时不说话（省额度）；只有被逼到冲四的时候嘀咕一句，程序给，不调用模型
            if (userThreat(b) < 10_000 && userThreat(nb) >= 10_000) void say('char', ['……', '等等', '嗯？', '你来真的'][Math.floor(Math.random() * 4)]!);
          };
          const edge = (i: number) => {
            const x = i % N;
            const y = Math.floor(i / N);
            const star = [3, 7, 11].includes(x) && [3, 7, 11].includes(y) && (x === 7) === (y === 7);
            return `${y === 0 ? ' sp-e-t' : ''}${y === N - 1 ? ' sp-e-b' : ''}${x === 0 ? ' sp-e-l' : ''}${x === N - 1 ? ' sp-e-r' : ''}${star ? ' sp-star' : ''}`;
          };
          const undo = async () => {
            const hs = [...((st.hist as number[]) ?? [])];
            if (hs.length < 2 || g.over) return phone.toast('没有可以悔的棋');
            const nb = [...b];
            nb[hs.pop()!] = 0;
            nb[hs.pop()!] = 0;
            await app.gameUpdate(id, x => Object.assign(x.state, { board: nb, hist: hs, moves: Math.max(0, moves - 1), lastAi: hs.at(-1) ?? -1, undo: Number(st.undo ?? 0) + 1 }));
            void say('char', ['行吧', '又悔？', '就这一次', '……'][Number(st.undo ?? 0) % 4]!);
          };
          if (moves > 0 && !g.over) pose = userThreat(b) >= 10_000 ? '坐直了，很认真' : Number(st.level) === 3 ? '托着下巴盯着棋盘' : Number(st.level) === 1 ? '随手摆弄着棋子' : POSE.gomoku[0];
          table.replaceChildren(
            h('div', { class: 'sp-gm-info' }, h('span', null, '你 ●'), h('span', null, `第 ${moves} 手`), h('span', null, `${name} ○`)),
            h(
              'div',
              { class: 'sp-gm-board', style: { gridTemplateColumns: `repeat(${N}, 1fr)` } },
              b.map((v, i) => h('button', { class: `sp-gm-cell${v === 1 ? ' sp-b' : v === 2 ? ' sp-w' : ''}${i === lastAi ? ' sp-last' : ''}${edge(i)}`, 'aria-label': `${Math.floor(i / N) + 1} 行 ${(i % N) + 1} 列`, onclick: () => void place(i) })),
            ),
            ...(g.over ? [overCard(g)] : []),
          );
          if (!g.over) acts.append(actions(['悔棋', () => void undo()], ['认输', () => finish(`{{user}} 认输，${name} 赢了`)]));
          if (!g.log.length && !busy && !st.greeted) {
            void app.gameUpdate(id, x => (x.state.greeted = true));
            void ask('{{user}} 叫你下五子棋，刚摆好棋盘。按你的性格说一句。', '{"say":"…"}', j => chat(j.say));
          }
          break;
        }
        case 'truth': {
          const tierKey = ((st.tier as Tier) ?? 'daily') as Tier;
          const tier = TIER_LABEL[tierKey];
          const used = (st.used as string[]) ?? [];
          const card = st.card as { type: string; text: string; from: string } | undefined;
          const waiting = String(st.waiting ?? '');
          /** 给 TA 一张牌（抽的或自己写的），TA 来答 / 做 */
          const toTa = async (type: '真心话' | '大冒险', text: string) => {
            await app.gameUpdate(id, x => Object.assign(x.state, { card: { type, text, from: 'user' }, used: [...used, text].slice(-60), waiting: '' }));
            await say('user', `【${type}】${text}`);
            await ask(
              type === '真心话'
                ? `真心话（尺度：${tier}）。{{user}} 问你：“${text}”。按你的性格和你们现在的关系回答：可以认真答、半开玩笑、回避、反问，或者不答认罚。`
                : `大冒险（尺度：${tier}）。{{user}} 让你：“${text}”。能在手机上做的就照做，用文字写你发了什么（照片写成描述）；也可以讨价还价，或者认罚不做。`,
              '{"say":"你的回答，或者你怎么做的"}',
              j => chat(j.say),
            );
          };
          const draw = (type: '真心话' | '大冒险') => {
            const pool = type === '真心话' ? [...TRUTH[tierKey], ...bank.truth[tierKey]] : [...DARE[tierKey], ...bank.dare[tierKey]];
            const t = drawCard(pool, used);
            if (t) void toTa(type, t);
          };
          const taAsk = () => {
            const cands = [drawCard([...TRUTH[tierKey], ...bank.truth[tierKey]], used), drawCard([...TRUTH[tierKey], ...bank.truth[tierKey]], used), drawCard([...DARE[tierKey], ...bank.dare[tierKey]], used), drawCard([...DARE[tierKey], ...bank.dare[tierKey]], used)].filter(Boolean) as string[];
            void ask(
              `轮到你问{{user}}了（尺度：${tier}）。手上抽到这几张牌：\n${cands.map((c, i) => `${i + 1}. ${i < 2 ? '真心话' : '大冒险'}：${c}`).join('\n')}\n挑一张你最想问的（按你的性格和你对{{user}}好奇的地方），也可以不用牌，自己出一个更想问的。`,
              '{"pick":"选的牌号 1~4，自己出题就写 0","type":"真心话 或 大冒险","question":"自己出的题（pick 为 0 时）","say":"出题时顺口说的一小句，可以空"}',
              async j => {
                const n = Number(j.pick);
                const q = n >= 1 && n <= cands.length ? cands[n - 1]! : String(j.question ?? '').trim();
                if (!q) return;
                const type = n >= 1 && n <= cands.length ? (n <= 2 ? '真心话' : '大冒险') : String(j.type ?? '真心话').includes('冒险') ? '大冒险' : '真心话';
                await app.gameUpdate(id, x => Object.assign(x.state, { card: { type, text: q, from: 'char' }, waiting: q, used: [...used, q].slice(-60) }));
                await chat(j.say);
                await say('char', `【${type}】${q}`);
              },
            );
          };
          pose = waiting ? '看着你，等你回答' : card?.from === 'user' ? '盯着手里的牌' : POSE.truth[0];
          table.replaceChildren(
            ...nn(
              tierChips(),
              card ? h('div', { class: `sp-gm-tcard ${card.type === '真心话' ? 'sp-truth' : 'sp-dare'}` }, h('small', null, `${card.from === 'user' ? `你给 ${name}` : `${name} 给你`} · ${card.type}`), h('b', null, card.text)) : h('div', { class: 'sp-gm-tcard sp-gm-back' }, h('b', null, '抽一张')),
              g.over ? overCard(g) : null,
            ),
          );
          if (!g.over) {
            acts.append(actions(['抽真心话给 TA', () => draw('真心话')], ['抽大冒险给 TA', () => draw('大冒险')], ['轮到 TA 问我', taAsk], ['结束', () => finish('玩了一会儿真心话大冒险', g.log.slice(-4).map(l => l.text).join(' / '))]));
            if (waiting)
              withInput('回答 TA（或者写“认罚”）', t =>
                void say('user', t)
                  .then(() => app.gameUpdate(id, x => (x.state.waiting = '')))
                  .then(() => ask(`{{user}} 回答了你出的题（“${waiting}”）：“${t}”。按你的性格回应一句（追问、起哄、吐槽都行）。`, '{"say":"…"}', j => chat(j.say))),
              );
            else withInput('自己出一题给 TA（真心话直接写，大冒险前面加“冒险：”）', t => void toTa(/^冒险[:：]/.test(t) ? '大冒险' : '真心话', t.replace(/^冒险[:：]\s*/, '')));
          }
          break;
        }
        case 'guess': {
          const word = String(st.word ?? '');
          const mode = String(st.mode ?? '');
          const tries = Number(st.tries ?? 0);
          /** TA 猜我出的题：每次带上目前所有的提示和 TA 猜错过的词 */
          const taGuess = (hints: string[], wrong: string[]) =>
            ask(
              `你说我猜，{{user}} 出题你来猜。{{user}} 给的描述和提示：${hints.map(x => `“${x}”`).join('、')}。${wrong.length ? `你已经猜错过：${wrong.join('、')}。` : ''}认真想，猜一个具体的词（不要重复猜错过的）。`,
              '{"guess":"你猜的词，一个词","say":"边猜边说的一小句，可以空"}',
              async j => {
                const gs = String(j.guess ?? '').trim().slice(0, 12);
                await say('char', gs ? `是「${gs}」吗？` : '……想不出来');
                await chat(j.say);
                if (gs && guessHit(gs, word)) return finish(`${name} 猜中了「${word}」`);
                await app.gameUpdate(id, x => Object.assign(x.state, { tries: Number(x.state.tries ?? 0) + 1, wrong: [...((x.state.wrong as string[]) ?? []), gs].filter(Boolean) }));
              },
            );
          /** TA 出题：谜底由程序从词库里抽，TA 只负责描述 */
          const taSet = () => {
            const { word: w, cat } = randomWord(Math.random, bank.words);
            void ask(
              `你说我猜，这轮你描述、{{user}} 来猜。谜底是「${w}」（${cat}）。用一两句话描述它，按你的说话方式来，可以绕一点、可以耍点小坏，但不能说出这个词，也不能说出词里的字。`,
              '{"hint":"你的描述","say":"出题时顺口说的一小句，可以空"}',
              async j => {
                const hint = String(j.hint ?? '').trim();
                await app.gameUpdate(id, x => Object.assign(x.state, { mode: 'ta', word: w, cat, tries: 0 }));
                await chat(j.say);
                await say('char', !hint || hintLeaks(hint, w) ? `（说漏了，重新说）是${cat}里的一个` : hint);
              },
            );
          };
          pose = mode === 'ta' ? '举着词卡，挡住不让你看' : mode === 'me' ? '盯着你，在猜' : POSE.guess[0];
          table.replaceChildren(
            ...nn(
              mode && word && !g.over
                ? h('div', { class: 'sp-gm-wordcard' }, mode === 'me' ? h('span', null, '你的谜底（TA 看不到）', h('b', null, word)) : h('span', null, `${String(st.cat ?? '')}`, h('b', null, '？'.repeat(Math.min(6, [...word].length)))), h('small', null, `猜了 ${tries} 次`))
                : !g.over
                  ? h('div', { class: 'sp-gm-wordcard sp-gm-back' }, h('span', null, '谁来出题？'))
                  : null,
              g.over ? overCard(g) : null,
            ),
          );
          if (g.over) break;
          acts.append(
            actions(
              ...((!mode
                ? [
                    ['TA 出题，我来猜', taSet],
                    ['我出题，TA 来猜', () => void app.gameUpdate(id, x => Object.assign(x.state, { mode: 'me-setup' }))],
                  ]
                : mode === 'ta'
                  ? [
                      ['再给点提示', () => void ask(`你出的谜底是「${word}」，{{user}} 还没猜到。再给一个新的提示，不能说出谜底或者谜底里的字。`, '{"hint":"提示","say":"可以空"}', async j => { const t = String(j.hint ?? '').trim(); await chat(j.say); await say('char', !t || hintLeaks(t, word) ? '……这个不能说，你再想想' : t); })],
                      ['不猜了', () => (void say('char', `答案是「${word}」`), finish(`{{user}} 没猜出「${word}」`))],
                    ]
                  : mode === 'me'
                    ? [
                        ['TA 猜对了', () => finish(`${name} 猜中了「${word}」`)],
                        ['公布答案', () => (void say('user', `答案是「${word}」`), finish(`${name} 没猜出「${word}」`))],
                      ]
                    : []) as [string, () => void][]),
            ),
          );
          if (mode === 'me-setup')
            withInput('先写谜底，空格后写描述，例如：雨伞 下雨出门要带', t => {
              const [w, ...rest] = t.trim().split(/[\s/／]+/);
              const desc = rest.join(' ').trim();
              if (!w || !desc) return phone.toast('谜底和描述之间空一格');
              if (hintLeaks(desc, w)) return phone.toast('描述里不能有谜底');
              void app
                .gameUpdate(id, x => Object.assign(x.state, { mode: 'me', word: w, tries: 0, hints: [desc], wrong: [] }))
                .then(() => say('user', desc))
                .then(() => taGuess([desc], []));
            });
          else if (mode === 'me')
            withInput('不对的话再给个提示', t => {
              if (hintLeaks(t, word)) return phone.toast('提示里不能有谜底');
              const hints = [...((st.hints as string[]) ?? []), t];
              void app
                .gameUpdate(id, x => (x.state.hints = hints))
                .then(() => say('user', t))
                .then(() => taGuess(hints, (st.wrong as string[]) ?? []));
            });
          else if (mode === 'ta')
            withInput('输入你猜的词', t => {
              const ok = guessHit(t, word);
              void say('user', t)
                .then(() => app.gameUpdate(id, x => (x.state.tries = Number(x.state.tries ?? 0) + 1)))
                .then(async (): Promise<unknown> => {
                  if (ok) {
                    finish(`{{user}} 猜中了「${word}」`);
                    return ask(`{{user}} 猜中了你的谜底「${word}」。按你的性格说一句。`, '{"say":"…"}', j => chat(j.say));
                  }
                  // 猜错的回应由程序给，不调用模型；想要新提示点“再给点提示”
                  const close = [...t].some(ch => word.includes(ch));
                  return say('char', close ? ['接近了', '有点意思了', '方向对了'][Math.floor(Math.random() * 3)]! : ['不是', '不对', '差远了', '再想想'][Math.floor(Math.random() * 4)]!);
                });
            });
          break;
        }
        case 'soup': {
          const soup = st.soup as Soup | string | undefined;
          // 旧对局里汤面是字符串
          const sp: Soup | null = typeof soup === 'string' ? { id: 'old', title: '', q: soup, a: String(st.answer ?? ''), keys: [] } : (soup ?? null);
          const hits = (st.hits as number[]) ?? [];
          const keysText = (s2: Soup) => (s2.keys.length ? `\n关键点（{{user}} 要猜到这些才算还原真相）：\n${s2.keys.map((k, i) => `${i + 1}. ${k}`).join('\n')}` : '');
          const serve = async (x: Soup) => {
            await app.gameUpdate(id, gg => Object.assign(gg.state, { soup: x, hits: [], used: [...((gg.state.used as string[]) ?? []), x.id] }));
            await ask(`你来当海龟汤的主持人，这碗汤叫「${x.title}」。按你的性格说一句开场（比如“来，只能问是不是”），不要透露汤底。`, '{"say":"…"}', j => chat(j.say));
          };
          const markHits = async (j: Record<string, unknown>, s2: Soup) => {
            const add = (Array.isArray(j.hit) ? j.hit : [j.hit]).map(Number).filter(n => n >= 1 && n <= s2.keys.length).map(n => n - 1);
            const next = [...new Set([...hits, ...add])];
            await app.gameUpdate(id, gg => (gg.state.hits = next));
            if (s2.keys.length && next.length >= s2.keys.length) finish(`{{user}} 还原了「${s2.title}」的真相`);
          };
          pose = sp ? POSE.soup[0] : '把汤碗推到你面前';
          table.replaceChildren(
            ...nn(
              sp
                ? h(
                    'div',
                    { class: 'sp-gm-soup' },
                    h('small', null, sp.title ? `「${sp.title}」${sp.red ? ' · 红汤' : ''}` : '汤面'),
                    h('p', null, sp.q),
                    sp.keys.length ? h('div', { class: 'sp-gm-keys' }, h('span', null, `关键点 ${hits.length}/${sp.keys.length}`), ...sp.keys.map((k, i) => h('i', { class: hits.includes(i) ? 'sp-on' : '', title: hits.includes(i) || g.over ? k : '还没猜到' }, hits.includes(i) || g.over ? k : '？'))) : null,
                  )
                : h('div', { class: 'sp-gm-soup sp-gm-back' }, h('p', null, '选一碗汤')),
              g.over && sp ? h('div', { class: 'sp-gm-soup sp-answer' }, h('small', null, '汤底'), h('p', null, sp.a)) : null,
              g.over ? overCard(g) : null,
            ),
          );
          if (g.over) break;
          const used = (st.used as string[]) ?? [];
          if (!sp)
            acts.append(
              actions(
                ['来一碗清汤', () => { const x = pickSoup(used, 'clear', bank.soups); if (x) void serve(x); }],
                ['来一碗红汤', () => { const x = pickSoup(used, 'red', bank.soups); if (x) void serve(x); }],
                [
                  '让 TA 现编一碗',
                  () =>
                    void ask('你来当海龟汤的出题人，现编一碗：一个简短、离奇但逻辑自洽的小故事（汤面），和它背后的真相（汤底）。汤底要有真正的反转，能解释汤面里的每一句；再列 2~4 个猜到就算还原真相的关键点。不要和你们的剧情扯上关系。', '{"title":"四个字以内的名字","soup":"汤面","answer":"汤底","keys":["关键点"],"say":"开场说一句"}', async j => {
                      const x: Soup = { id: `ai_${Date.now().toString(36)}`, title: String(j.title ?? '现编的').slice(0, 10), q: String(j.soup ?? ''), a: String(j.answer ?? ''), keys: (Array.isArray(j.keys) ? j.keys : []).map(String).filter(Boolean).slice(0, 4) };
                      if (!x.q || !x.a) return phone.toast('TA 没编好，再点一次');
                      await app.gameUpdate(id, gg => Object.assign(gg.state, { soup: x, hits: [] }));
                      await chat(j.say);
                    }),
                ],
              ),
            );
          else {
            acts.append(
              actions(
                ['我猜到了', () => withInput('说出你猜的真相', t => void say('user', `【我猜】${t}`).then(() => ask(`你是海龟汤主持人。汤底：“${sp.a}”${keysText(sp)}\n{{user}} 猜真相：“${t}”。判断猜中了哪些关键点、是不是基本还原了真相，再按你的性格说一句。`, '{"correct":true,"hit":[关键点编号],"say":"…"}', async j => {
                  await chat(j.say);
                  await markHits(j, sp);
                  if (j.correct === true) finish(`{{user}} 还原了${sp.title ? `「${sp.title}」` : '海龟汤'}的真相`);
                })))],
                ['揭晓汤底', () => finish(`${sp.title ? `「${sp.title}」` : '海龟汤'}没猜出来，看了汤底`)],
              ),
            );
            withInput('问一个能用“是 / 不是”回答的问题', t =>
              void say('user', t).then(() =>
                ask(`你是海龟汤的主持人。汤底是：“${sp.a}”（不能直接说出来）${keysText(sp)}\n{{user}} 问：“${t}”。先严格按汤底判定；这个问题如果问中了某个关键点，写进 hit。再按你的性格加半句（起哄、吐槽、“你怎么想到的”都行，可以不加）。`, '{"judge":"是 / 不是 / 无关 / 接近了 / 很关键 之一","hit":[],"say":"半句话，可以空"}', async j => {
                  const jd = String(j.judge ?? '').trim();
                  await say('char', `${/^(是|不是|无关|接近了|很关键)$/.test(jd) ? `【${jd}】` : jd ? `【${jd.slice(0, 4)}】` : '【无关】'}${gameSay(j.say)}`);
                  await markHits(j, sp);
                }),
              ),
            );
          }
          break;
        }
        case 'chain': {
          const mode = String(st.mode ?? 'idiom') as 'idiom' | 'poem';
          const last = String(st.last ?? '');
          const key = String(st.key ?? '月');
          const words = ((st.words as { who: string; t: string }[]) ?? []).slice(-10);
          const push = (who: string, t: string) => app.gameUpdate(id, x => (x.state.words = [...((x.state.words as unknown[]) ?? []), { who, t }].slice(-40)));
          pose = busy ? POSE.chain[1] : words.length ? '等你接' : POSE.chain[0];
          table.replaceChildren(
            ...nn(
              !words.length && !g.over
                ? h(
                    'div',
                    { class: 'sp-gm-acts' },
                    h('button', { class: `sp-chip${mode === 'idiom' ? ' sp-on' : ''}`, onclick: () => void app.gameUpdate(id, x => (x.state.mode = 'idiom')) }, '成语接龙'),
                    h('button', { class: `sp-chip${mode === 'poem' ? ' sp-on' : ''}`, onclick: () => void app.gameUpdate(id, x => (x.state.mode = 'poem')) }, '飞花令'),
                  )
                : null,
              mode === 'poem' && !words.length && !g.over ? h('div', { class: 'sp-gm-acts' }, h('span', { class: 'sp-gm-label' }, '令字'), LING_ZI.map(k => h('button', { class: `sp-chip${key === k ? ' sp-on' : ''}`, onclick: () => void app.gameUpdate(id, x => (x.state.key = k)) }, k))) : null,
              h(
                'div',
                { class: 'sp-gm-scroll' },
                mode === 'poem' ? h('span', { class: 'sp-gm-seal' }, key) : null,
                words.length ? words.map(w => h('span', { class: `sp-gm-word${w.who === 'user' ? ' sp-mine' : ''}` }, w.t)) : h('span', { class: 'sp-gm-word sp-empty-w' }, mode === 'idiom' ? '成语接龙' : '飞花令'),
              ),
              g.over ? overCard(g) : null,
            ),
          );
          if (g.over) break;
          acts.append(actions(['我认输', () => finish(`${name} 赢了${mode === 'idiom' ? '成语接龙' : '飞花令'}`)]));
          withInput(mode === 'idiom' ? (last ? `接「${last[last.length - 1]}」开头的成语` : '说一个成语开始') : `说一句含「${key}」字的诗`, t => {
            const bad = chainOk(mode, mode === 'idiom' ? last || undefined : undefined, t, key);
            if (bad) return phone.toast(bad);
            void say('user', t)
              .then(() => push('user', t.trim()))
              .then(() => app.gameUpdate(id, x => (x.state.last = t.trim())))
              .then(() =>
                ask(
                  mode === 'idiom' ? `成语接龙，{{user}} 说了“${t}”。你接一个以「${t.trim().slice(-1)}」开头的四字成语（不要和前面重复）；实在接不上就认输。` : `飞花令，令字是「${key}」，{{user}} 说了“${t}”。你说一句含有「${key}」字的真实诗句（不要和前面重复）；想不出就认输。`,
                  '{"word":"你的成语或诗句；认输就留空","say":"边玩边说的一小句，可以空"}',
                  async j => {
                    const w = String(j.word ?? '').trim();
                    const bad2 = w ? chainOk(mode, mode === 'idiom' ? t.trim() : undefined, w, key) : '认输';
                    await say('char', w || '接不上了，我认输');
                    await chat(j.say);
                    if (bad2) return finish(`{{user}} 赢了${mode === 'idiom' ? '成语接龙' : '飞花令'}`);
                    await push('char', w);
                    await app.gameUpdate(id, x => (x.state.last = w));
                  },
                ),
              );
          });
          break;
        }
      }
      drawStage(g, s, pose);
    };
    render();
    return { el, update: render };
  };
}

// ---------- 题库 ----------

function bankView(phone: Phone): View {
  const body = h('div', { class: 'sp-app-body sp-settings sp-gm-bank' });
  const draw = () => {
    const b = bankOf(phone);
    const save = () => (saveSettings(), draw());
    const importBox = (label: string, ph: string, run: (t: string) => number) => {
      const ta = h('textarea', { class: 'sp-field', rows: 4, placeholder: ph }) as HTMLTextAreaElement;
      return h(
        'div',
        { class: 'sp-set-row sp-set-block' },
        ta,
        h(
          'div',
          { class: 'sp-api-row' },
          h('button', { class: 'sp-mini-btn', onclick: () => { const n = run(ta.value); ta.value = ''; phone.toast(n ? `加了 ${n} 条` : '没读到内容'); save(); } }, label),
        ),
      );
    };
    const section = (title: string, ...kids: (HTMLElement | null)[]) => h('div', { class: 'sp-set-section' }, h('div', { class: 'sp-set-title' }, title), ...kids.filter(Boolean));
    const count = (a: number, mine: number) => h('p', { class: 'sp-set-note' }, `内置 ${a} 条${mine ? `，你加的 ${mine} 条` : ''}`);
    const clear = (what: string, fn: () => void) => h('button', { class: 'sp-mini-btn sp-danger', onclick: async () => (await askUser(`清空你加的${what}？内置的不受影响`)) && (fn(), save()) }, '清空我加的');
    const tierBox = (kind: 'truth' | 'dare') =>
      (Object.keys(TIER_LABEL) as Tier[]).map(t =>
        h(
          'details',
          { class: 'sp-set-adv' },
          h('summary', null, `${TIER_LABEL[t]}`, h('small', null, ` 内置 ${(kind === 'truth' ? TRUTH : DARE)[t].length} · 你加的 ${b[kind][t].length}`)),
          importBox('加进去', '一行一条', txt => {
            const add = parseLines(txt).filter(x => !b[kind][t].includes(x));
            b[kind][t] = [...b[kind][t], ...add].slice(-500);
            return add.length;
          }),
          b[kind][t].length ? clear(`${TIER_LABEL[t]}${kind === 'truth' ? '真心话' : '大冒险'}`, () => (b[kind][t] = [])) : null,
        ),
      );
    const mySoups = b.soups;
    body.replaceChildren(
      h('p', { class: 'sp-set-note' }, '抽题时内置的和你加的混在一起。你加的题存在这台设备上，所有聊天通用。'),
      section('真心话', ...tierBox('truth')),
      section('大冒险', ...tierBox('dare')),
      section(
        '你说我猜的词',
        count(Object.values(WORDS).flat().length, b.words.length),
        importBox('加进去', '一行一个词', txt => {
          const add = parseLines(txt, 12).filter(x => !b.words.includes(x));
          b.words = [...b.words, ...add].slice(-1000);
          return add.length;
        }),
        b.words.length ? clear('词', () => (b.words = [])) : null,
      ),
      section(
        '海龟汤',
        count(SOUPS.length, mySoups.length),
        importBox('加进去', '每碗之间空一行：\n标题：可以不写\n汤面：……\n汤底：……\n关键点：……；……（可以不写）\n红汤：是（可以不写）', txt => {
          const add = parseSoups(txt);
          b.soups = [...b.soups, ...add].slice(-300);
          return add.length;
        }),
        ...mySoups.slice(-30).map(x =>
          h('div', { class: 'sp-set-row' }, h('span', { class: 'sp-set-label' }, `${x.title}${x.red ? ' · 红汤' : ''}`, h('small', null, x.q.slice(0, 40))), h('button', { class: 'sp-mini-btn', onclick: () => ((b.soups = b.soups.filter(y => y.id !== x.id)), save()) }, '删除')),
        ),
      ),
    );
  };
  draw();
  const el = h('div', { class: 'sp-app-screen' }, nav(phone, '题库'), body);
  return { el };
}
