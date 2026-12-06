/** 小游戏 App：五子棋、真心话大冒险、你说我猜、海龟汤、接龙 / 飞花令 */
import { aiMove, chainOk, emptyBoard, GAME_INFO, isWin, levelFor, N, type Board } from '../core/games.ts';
import type { GameKind, GameSession } from '../core/types.ts';
import { displayName } from '../core/views.ts';
import { h, icon } from './dom.ts';
import type { Phone, View, ViewFactory } from './phone.ts';
import { nav, nn, pav } from './social-views.ts';
import { pickPerson } from './chat-view.ts';

const KINDS: GameKind[] = ['gomoku', 'truth', 'guess', 'soup', 'chain'];
const GLYPH: Record<GameKind, Parameters<typeof icon>[0]> = { gomoku: 'grid', truth: 'heart2', guess: 'chat', soup: 'search', chain: 'link' };

export function gamesApp(phone: Phone): View {
  const pane = phone.creating;
  const app = phone.app;
  const body = h('div', { class: 'sp-app-body sp-gm' });
  const el = h('div', { class: 'sp-app-screen' }, nav(phone, '游戏'), body);
  const start = async (kind: GameKind) => {
    const s = app.state;
    if (!s) return;
    const people = Object.values(s.people)
      .filter(p => s.contacts[p.id] && !p.status)
      .map(p => ({ id: p.id, name: s.contacts[p.id]?.remark || p.name }));
    if (!people.length) return phone.toast('还没有联系人');
    const who = await pickPerson(phone, `和谁玩${GAME_INFO[kind].name}？`, people);
    if (!who) return;
    const init: Record<string, unknown> = kind === 'gomoku' ? { board: emptyBoard(), level: levelFor(s.people[who]), moves: 0 } : kind === 'chain' ? { mode: 'idiom', last: '' } : {};
    const r = await app.startGame(kind, who, init);
    if (!r.ok) return phone.toast(r.reason);
    pane.push(gameView(r.eventId));
  };
  const render = () => {
    const s = app.state;
    if (!s) return body.replaceChildren(h('div', { class: 'sp-empty' }, '先在酒馆里打开一个聊天'));
    const going = (s.games ?? []).filter(g => !g.over);
    const done = (s.games ?? []).filter(g => g.over).slice(0, 8);
    body.replaceChildren(
      ...nn(
        going.length ? h('div', { class: 'sp-section-title' }, '进行中') : null,
        ...going.map(g => h('button', { class: 'sp-gm-row', onclick: () => pane.push(gameView(g.id)) }, pav(s, g.with, 36), h('span', null, h('b', null, GAME_INFO[g.kind].name), h('small', null, `和 ${displayName(s, g.with)}`)), icon('chevron', 14))),
        h('div', { class: 'sp-section-title' }, '开一局'),
        h(
          'div',
          { class: 'sp-gm-grid' },
          KINDS.map(k => h('button', { class: 'sp-gm-card', onclick: () => void start(k) }, h('span', { class: 'sp-gm-ic' }, icon(GLYPH[k], 22)), h('b', null, GAME_INFO[k].name), h('small', null, GAME_INFO[k].desc))),
        ),
        done.length ? h('div', { class: 'sp-section-title' }, '最近') : null,
        ...done.map(g => h('div', { class: 'sp-gm-row sp-gm-done' }, pav(s, g.with, 30), h('span', null, h('b', null, `${GAME_INFO[g.kind].name} · ${displayName(s, g.with)}`), h('small', null, (g.over ?? '').replaceAll('{{user}}', '你'))), h('button', { class: 'sp-mini-btn', onclick: () => void app.deleteGame(g.id) }, '删除'))),
        h('p', { class: 'sp-hint' }, '玩完的结果会告诉正文（例如“和 TA 下五子棋，TA 赢了”）。游戏里 TA 也会遵守人设，不会借游戏说出还没揭晓的事。'),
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
    const g0 = app.state?.games?.find(g => g.id === id);
    const title = h('div', { class: 'sp-nav-title' }, g0 ? GAME_INFO[g0.kind].name : '游戏');
    const body = h('div', { class: 'sp-app-body sp-gm-play' });
    const bar = h('div', { class: 'sp-gm-bar' });
    const el = h('div', { class: 'sp-app-screen' }, nav(phone, title), body, bar);
    let busy = false;
    const game = () => app.state?.games?.find(g => g.id === id);
    const say = (who: string, text: string) => app.gameUpdate(id, g => g.log.push({ who, text: text.slice(0, 400) }));
    /** 请人物说话；拿到 JSON 后交给 then */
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

    const logEl = (g: GameSession) => {
      const s = app.state!;
      return h(
        'div',
        { class: 'sp-gm-log' },
        ...g.log.slice(-30).map(l => h('div', { class: `sp-msg${l.who === 'user' ? ' sp-mine' : ''}` }, l.who === 'user' ? null : pav(s, g.with, 28), h('div', { class: 'sp-bubble' }, l.text))),
        busy ? h('div', { class: 'sp-typing' }, `${displayName(s, g.with)} 正在想…`) : null,
      );
    };
    const finish = (result: string, highlight = '') => void app.endGame(id, result, highlight).then(r => phone.toast(r.ok ? '这局结束了，结果会告诉正文' : r.reason));

    const render = () => {
      const g = game();
      if (!g) return body.replaceChildren(h('div', { class: 'sp-empty' }, '对局不存在'));
      const s = app.state!;
      const name = displayName(s, g.with);
      const st = g.state;
      bar.replaceChildren();
      onSend = null;
      const actions = (...btns: [string, () => void][]) => h('div', { class: 'sp-gm-acts' }, btns.map(([l, f]) => h('button', { class: 'sp-btn-small', disabled: busy || !!g.over, onclick: f }, l)));
      const withInput = (ph: string, fn: (t: string) => void) => {
        input.placeholder = ph;
        onSend = fn;
        bar.replaceChildren(h('div', { class: 'sp-composer' }, input, sendBtn));
      };
      const overNote = g.over ? h('div', { class: 'sp-gm-over' }, `结束：${g.over.replaceAll('{{user}}', '你')}`) : null;

      switch (g.kind) {
        case 'gomoku': {
          const b = st.board as Board;
          const lastAi = Number(st.lastAi ?? -1);
          const place = async (i: number) => {
            if (busy || g.over || b[i]) return;
            const nb = [...b];
            nb[i] = 1;
            const moves = Number(st.moves ?? 0) + 1;
            if (isWin(nb, i)) {
              await app.gameUpdate(id, x => Object.assign(x.state, { board: nb, moves }));
              finish(`{{user}} 赢了（${moves} 手）`);
              return ask('{{user}} 刚刚赢了这局五子棋。按你的性格说一句（服气、不服、想再来一局都可以）。', '{"say":"…"}', j => say('char', String(j.say ?? '')));
            }
            const ai = aiMove(nb, Number(st.level) as 1 | 2 | 3);
            nb[ai] = 2;
            await app.gameUpdate(id, x => Object.assign(x.state, { board: nb, moves, lastAi: ai }));
            if (isWin(nb, ai)) {
              finish(`${name} 赢了（${moves} 手）`);
              return ask('你刚刚赢了这局五子棋。按你的性格说一句。', '{"say":"…"}', j => say('char', String(j.say ?? '')));
            }
            if (nb.every(v => v)) return finish('平局');
            // 偶尔聊两句，不每步都说（省额度）
            if (moves % 6 === 0) void ask(`你们正在下五子棋，已经下了 ${moves} 手。按你的性格随口说一句（可以是对局面的感受，也可以是闲聊），不说也行就返回空字符串。`, '{"say":"…或空字符串"}', j => (String(j.say ?? '').trim() ? say('char', String(j.say)) : undefined));
          };
          const cells = h(
            'div',
            { class: 'sp-gm-board', style: { gridTemplateColumns: `repeat(${N}, 1fr)` } },
            b.map((v, i) => h('button', { class: `sp-gm-cell${v === 1 ? ' sp-b' : v === 2 ? ' sp-w' : ''}${i === lastAi ? ' sp-last' : ''}`, 'aria-label': `${Math.floor(i / N) + 1} 行 ${(i % N) + 1} 列`, onclick: () => void place(i) })),
          );
          body.replaceChildren(
            ...nn(
              h('div', { class: 'sp-gm-info' }, h('span', null, '你执黑 ●'), h('span', null, `${name} 执白 ○`), h('span', null, `第 ${Number(st.moves ?? 0)} 手`)),
              cells,
              overNote,
              actions(['TA 认真下', () => void app.gameUpdate(id, x => (x.state.level = 3))], ['TA 随便下', () => void app.gameUpdate(id, x => (x.state.level = 1))], ['认输', () => finish(`{{user}} 认输，${name} 赢了`)]),
              logEl(g),
            ),
          );
          if (!g.log.length && !busy && !st.greeted) {
            void app.gameUpdate(id, x => (x.state.greeted = true));
            void ask('{{user}} 叫你下五子棋，刚开局。按你的性格说一句。', '{"say":"…"}', j => say('char', String(j.say ?? '')));
          }
          return;
        }
        case 'truth': {
          const waiting = String(st.waiting ?? '');
          body.replaceChildren(
            ...nn(
              logEl(g),
              overNote,
              actions(
                ['问 TA 真心话', () => withInput('问 TA 一个真心话问题', t => void say('user', `【真心话】${t}`).then(() => ask(`{{user}} 问你真心话：“${t}”。按你的性格和你们现在的关系回答：可以认真答、半开玩笑、回避或反问，但不要说出剧情里还没揭晓的秘密。`, '{"say":"…"}', j => say('char', String(j.say ?? '')))))],
                ['给 TA 出大冒险', () => withInput('给 TA 出一个能在手机上完成的大冒险', t => void say('user', `【大冒险】${t}`).then(() => ask(`{{user}} 给你出了大冒险：“${t}”。如果能在手机上做（比如发一句话、改个签名），就按你的性格照做或讨价还价，用文字说你怎么做的；太过分的可以拒绝。`, '{"say":"…"}', j => say('char', String(j.say ?? '')))))],
                [
                  '轮到 TA 问我',
                  () =>
                    void ask('轮到你问{{user}}了。按你的性格和你们现在的关系，出一个真心话问题或一个能在手机上完成的大冒险，不要越界。', '{"type":"真心话 或 大冒险","say":"问题或大冒险的内容"}', async j => {
                      await say('char', `【${String(j.type ?? '真心话')}】${String(j.say ?? '')}`);
                      await app.gameUpdate(id, x => (x.state.waiting = String(j.say ?? '')));
                    }),
                ],
                ['结束', () => finish('玩了一会儿真心话大冒险', g.log.slice(-4).map(l => l.text).join(' / '))],
              ),
            ),
          );
          if (waiting && !g.over)
            withInput('回答 TA', t =>
              void say('user', t)
                .then(() => app.gameUpdate(id, x => (x.state.waiting = '')))
                .then(() => ask(`{{user}} 回答了你的问题（“${waiting}”）：“${t}”。按你的性格简短回应一句。`, '{"say":"…"}', j => say('char', String(j.say ?? '')))),
            );
          return;
        }
        case 'guess': {
          const word = String(st.word ?? '');
          const mode = String(st.mode ?? '');
          body.replaceChildren(
            ...nn(
              logEl(g),
              overNote,
              mode === 'ta' && word && !g.over ? h('div', { class: 'sp-hint' }, `已经猜了 ${Number(st.tries ?? 0)} 次`) : null,
              actions(
                [
                  'TA 出题，我来猜',
                  () =>
                    void ask('你来出题：想一个你们俩都知道的普通词语（物品、地点、食物、动物、日常事物都行），用你的说话方式描述它，但不能说出这个词本身。', '{"word":"谜底词语","say":"你的描述"}', async j => {
                      await app.gameUpdate(id, x => Object.assign(x.state, { mode: 'ta', word: String(j.word ?? ''), tries: 0 }));
                      await say('char', String(j.say ?? ''));
                    }),
                ],
                ['我出题，TA 来猜', () => withInput('先写谜底（TA 看不到），再写描述，用“/”分开，例如：雨伞/下雨天出门要带的东西', t => {
                  const [w, ...rest] = t.split(/[/／]/);
                  const desc = rest.join('/').trim();
                  if (!w?.trim() || !desc) return phone.toast('格式：谜底/描述');
                  void app
                    .gameUpdate(id, x => Object.assign(x.state, { mode: 'me', word: w.trim() }))
                    .then(() => say('user', `【我出题】${desc}`))
                    .then(() => ask(`{{user}} 出了题，描述是：“${desc}”。按你的性格猜一个词（可以边猜边吐槽）。`, '{"guess":"你猜的词","say":"…"}', async j => {
                      const gs = String(j.guess ?? '');
                      await say('char', `${String(j.say ?? '')}${gs ? `（猜：${gs}）` : ''}`);
                      if (gs && (gs.includes(w.trim()) || w.trim().includes(gs))) finish(`${name} 猜中了「${w.trim()}」`);
                    }));
                })],
                ...(mode === 'ta' && word && !g.over ? ([['再给点提示', () => void ask(`你出的谜底是「${word}」，{{user}} 还没猜到。再给一个提示，不能说出谜底。`, '{"say":"提示"}', j => say('char', String(j.say ?? '')))], ['认输', () => (void say('char', `答案是：${word}`), finish(`{{user}} 没猜出「${word}」`))]] as [string, () => void][]) : []),
              ),
            ),
          );
          if (mode === 'ta' && word && !g.over)
            withInput('输入你猜的词', t => {
              const ok = t.includes(word) || (word.includes(t) && t.length >= Math.max(2, word.length - 1));
              void say('user', t)
                .then(() => app.gameUpdate(id, x => (x.state.tries = Number(x.state.tries ?? 0) + 1)))
                .then(async (): Promise<unknown> => {
                  if (ok) {
                    finish(`{{user}} 猜中了「${word}」`);
                    return ask(`{{user}} 猜中了你的谜底「${word}」。按你的性格说一句。`, '{"say":"…"}', j => say('char', String(j.say ?? '')));
                  }
                  return Number(game()?.state.tries ?? 0) % 2 === 0 ? ask(`{{user}} 猜“${t}”，不对（谜底是「${word}」，不能说出来）。按你的性格回应一句，可以带点提示。`, '{"say":"…"}', j => say('char', String(j.say ?? ''))) : say('char', '不对哦');
                });
            });
          return;
        }
        case 'soup': {
          const answer = String(st.answer ?? '');
          body.replaceChildren(
            ...nn(
              st.soup ? h('div', { class: 'sp-gm-soup' }, h('b', null, '汤面'), h('p', null, String(st.soup))) : null,
              logEl(g),
              overNote,
              g.over && answer ? h('div', { class: 'sp-gm-soup' }, h('b', null, '汤底'), h('p', null, answer)) : null,
              actions(
                ...(!st.soup
                  ? ([
                      [
                        '请 TA 出一碗汤',
                        () =>
                          void ask('你来当海龟汤的出题人：编一个简短、离奇但逻辑自洽的小故事（汤面），以及它背后的真相（汤底）。不要恐怖血腥，也不要和你们的剧情扯上关系。', '{"soup":"汤面","answer":"汤底","say":"开场说一句"}', async j => {
                            await app.gameUpdate(id, x => Object.assign(x.state, { soup: String(j.soup ?? ''), answer: String(j.answer ?? '') }));
                            await say('char', String(j.say ?? '来，问吧，我只回答是或不是。'));
                          }),
                      ],
                    ] as [string, () => void][])
                  : ([
                      ['揭晓汤底', () => finish('海龟汤没猜出来，看了汤底')],
                      ['我猜到了', () => withInput('说出你猜的真相', t => void say('user', `【我猜】${t}`).then(() => ask(`你出的汤底是：“${answer}”。{{user}} 猜：“${t}”。判断是否基本猜中，再按你的性格说一句。`, '{"correct":true,"say":"…"}', async j => {
                        await say('char', String(j.say ?? ''));
                        if (j.correct === true) finish('{{user}} 猜中了海龟汤');
                      })))],
                    ] as [string, () => void][])),
              ),
            ),
          );
          if (st.soup && !g.over)
            withInput('问一个能用“是 / 不是”回答的问题', t =>
              void say('user', t).then(() => ask(`汤底是：“${answer}”（不能直接说出来）。{{user}} 问：“${t}”。只能回答 是 / 不是 / 无关 / 接近了 之一，可以按你的性格加半句话。`, '{"say":"是 / 不是 / 无关 / 接近了，可以加半句"}', j => say('char', String(j.say ?? '')))),
            );
          return;
        }
        case 'chain': {
          const mode = String(st.mode ?? 'idiom') as 'idiom' | 'poem';
          const last = String(st.last ?? '');
          const key = String(st.key ?? '');
          body.replaceChildren(
            ...nn(
              h(
                'div',
                { class: 'sp-gm-acts' },
                h('button', { class: `sp-chip${mode === 'idiom' ? ' sp-on' : ''}`, disabled: g.log.length > 0, onclick: () => void app.gameUpdate(id, x => (x.state.mode = 'idiom')) }, '成语接龙'),
                h('button', { class: `sp-chip${mode === 'poem' ? ' sp-on' : ''}`, disabled: g.log.length > 0, onclick: () => void app.gameUpdate(id, x => Object.assign(x.state, { mode: 'poem', key: x.state.key || '月' })) }, '飞花令'),
                mode === 'poem' ? h('span', { class: 'sp-hint' }, `令字：「${key || '月'}」`) : null,
              ),
              logEl(g),
              overNote,
              actions(['我认输', () => finish(`${name} 赢了${mode === 'idiom' ? '成语接龙' : '飞花令'}`)]),
            ),
          );
          if (!g.over)
            withInput(mode === 'idiom' ? (last ? `接「${last[last.length - 1]}」开头的成语` : '说一个成语开始') : `说一句含「${key || '月'}」字的诗`, t => {
              const bad = chainOk(mode, mode === 'idiom' ? last || undefined : undefined, t, key || '月');
              if (bad) return phone.toast(bad);
              void say('user', t)
                .then(() => app.gameUpdate(id, x => (x.state.last = t.trim())))
                .then(() =>
                  ask(
                    mode === 'idiom' ? `成语接龙，{{user}} 说了“${t}”。你接一个以「${t.trim().slice(-1)}」开头的四字成语（不要和前面重复）；实在接不上就认输。` : `飞花令，令字是「${key || '月'}」，{{user}} 说了“${t}”。你说一句含有「${key || '月'}」字的真实诗句（不要和前面重复）；想不出就认输。`,
                    '{"word":"你的成语或诗句；认输就留空","say":"按你的性格说半句话（可选）"}',
                    async j => {
                      const w = String(j.word ?? '').trim();
                      const bad2 = w ? chainOk(mode, mode === 'idiom' ? t.trim() : undefined, w, key || '月') : '认输';
                      await say('char', `${w}${j.say ? `　${String(j.say)}` : ''}` || String(j.say ?? '我认输'));
                      if (bad2) return finish(`{{user}} 赢了${mode === 'idiom' ? '成语接龙' : '飞花令'}`);
                      await app.gameUpdate(id, x => (x.state.last = w));
                    },
                  ),
                );
            });
          return;
        }
      }
    };
    render();
    return { el, update: render };
  };
}
