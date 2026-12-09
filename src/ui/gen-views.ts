/**
 * 设置 → 写法 里的两个子页面：
 * - 最近的生成：发了什么、回了什么、哪些被采用 / 拦下及原因
 * - 写法方案：基础要求（可改）、从预设带上的条目、额外要求，可以存成几套
 */
import { ask } from './confirm.ts';
import { clearGenLog, genLog, humanReason, humanSummary, onGenLog, OUTCOME_LABEL, type GenEntry } from '../core/genlog.ts';
import { defaultProfile, STYLE_GUIDE, type WritingProfile } from '../core/prompt-extra.ts';
import { FEATURE_RULES, SHARED_RULES } from '../core/style.ts';
import { FEATURE_LABEL, presetList, saveSettings } from '../host/st.ts';
import type { ApiFeatureKey, Settings } from '../settings.ts';
import { h, switchEl } from './dom.ts';
import type { Phone, View } from './phone.ts';
import { nav, sheet } from './social-views.ts';

const fmtTime = (t: number) => new Date(t).toLocaleTimeString('zh-CN', { hour12: false });

function copyBtn(phone: Phone, text: () => string, label = '复制') {
  return h(
    'button',
    {
      class: 'sp-mini-btn',
      onclick: () =>
        void navigator.clipboard?.writeText(text()).then(
          () => phone.toast('已复制'),
          () => phone.toast('复制失败'),
        ),
    },
    label,
  );
}

function block(phone: Phone, title: string, text: string, open = false) {
  return h(
    'details',
    { class: 'sp-gl-block', ...(open ? { open: true } : {}) },
    h('summary', null, title, h('small', null, ` ${text.length} 字`)),
    h('div', { class: 'sp-gl-tools' }, copyBtn(phone, () => text)),
    h('pre', { class: 'sp-gl-pre' }, text || '（空）'),
  );
}

function entryView(e: GenEntry) {
  return (phone: Phone): View => {
    const res = e.results ?? [];
    const el = h(
      'div',
      { class: 'sp-app-screen' },
      nav(phone, FEATURE_LABEL[e.feature] ?? e.feature),
      h(
        'div',
        { class: 'sp-app-body sp-gl' },
        h('p', { class: 'sp-set-note' }, `${fmtTime(e.at)} · 用时 ${(e.ms / 1000).toFixed(1)} 秒 · 发出 ${e.system.length + e.user.length} 字 · 收到 ${e.raw.length} 字${e.retry ? ' · 这是格式修复的重试' : ''}`),
        h('p', { class: `sp-gl-human${e.error ? ' sp-gl-err' : ''}` }, humanSummary(e)),
        e.error ? h('p', { class: 'sp-set-note' }, `原始错误：${e.error}`) : null,
        res.length
          ? h(
              'div',
              { class: 'sp-gl-results' },
              res.map(r =>
                h(
                  'div',
                  { class: `sp-gl-res sp-gl-${r.outcome}` },
                  h('b', null, OUTCOME_LABEL[r.outcome] ?? r.outcome),
                  h('span', null, r.type),
                  r.reason ? h('small', null, r.outcome === 'rejected' ? `${humanReason(r.reason)}（${r.reason}）` : r.reason) : null,
                ),
              ),
            )
          : null,
        block(phone, '模型的原始回复', e.raw, true),
        block(phone, '系统提示（规则）', e.system),
        block(phone, '发送的内容（资料和任务）', e.user),
        h('p', { class: 'sp-hint' }, '刷新页面就清空。'),
      ),
    );
    return { el };
  };
}

export function genLogView() {
  return (phone: Phone): View => {
    const pane = phone.creating;
    const list = h('div', { class: 'sp-app-body sp-gl' });
    const draw = () => {
      const all = genLog();
      list.replaceChildren(
        h('p', { class: 'sp-set-note' }, '最近 20 次请求。点开可以看发了什么、模型回了什么、哪些内容被采用或拦下（以及原因）。觉得人物说话不对劲时，可以从这里找原因。'),
        ...(() => {
          // 每种请求平均发出多少字：提示词有没有变长，一眼能看出来
          const real = all.filter(e => e.system || e.user);
          if (!real.length) return [];
          const by = new Map<string, number[]>();
          for (const e of real) by.set(e.feature, [...(by.get(e.feature) ?? []), e.system.length + e.user.length]);
          const parts = [...by].map(([f, ns]) => `${FEATURE_LABEL[f] ?? f} ${Math.round(ns.reduce((x, y) => x + y, 0) / ns.length)} 字`);
          return [h('p', { class: 'sp-set-note sp-gl-sum' }, `平均每次发出：${parts.join('，')}（约 ${Math.round(real.reduce((n, e) => n + e.system.length + e.user.length, 0) / real.length / 1.6)} token）`)];
        })(),
        ...(all.length
          ? all.map(e => {
              const sum = humanSummary(e) || `收到 ${e.raw.length} 字`;
              return h(
                'button',
                { class: 'sp-set-row sp-set-link sp-gl-item', onclick: () => pane.push(entryView(e)) },
                h('span', { class: 'sp-set-label' }, `${FEATURE_LABEL[e.feature] ?? e.feature}${e.retry ? '（重试）' : ''}`, h('small', null, `${fmtTime(e.at)} · ${(e.ms / 1000).toFixed(1)} 秒 · ${sum}`)),
              );
            })
          : [h('div', { class: 'sp-empty' }, '还没有请求')]),
      );
      if (all.length) list.append(h('button', { class: 'sp-cell sp-danger', onclick: () => clearGenLog() }, '清空记录'));
    };
    draw();
    const off = onGenLog(draw);
    const el = h('div', { class: 'sp-app-screen' }, nav(phone, '最近的生成'), list);
    return { el, destroy: off };
  };
}

const FEATS: { key: ApiFeatureKey; label: string }[] = [
  { key: 'update', label: '消息、朋友圈' },
  { key: 'square', label: '广场' },
  { key: 'shop', label: '商店' },
  { key: 'live', label: '电话、游戏、邮件' },
  { key: 'people', label: '导入 / 生成人物' },
];

/** 当前设置 → 方案 */
function currentProfile(s: Settings, id: string, name: string): WritingProfile {
  return { id, name, styleGuide: s.styleGuide !== false, guideText: s.styleGuideText ?? '', presetPicks: [...(s.presetPicks ?? [])], extraReq: s.extraReq ?? '', extraReqBy: { ...(s.extraReqBy ?? {}) } };
}

function applyProfile(s: Settings, p: WritingProfile): void {
  s.styleGuide = p.styleGuide;
  s.styleGuideText = p.guideText;
  s.presetPicks = [...p.presetPicks];
  s.extraReq = p.extraReq;
  s.extraReqBy = { ...p.extraReqBy } as Settings['extraReqBy'];
  s.writingActive = p.id;
}

/** 当前设置和正在用的方案比，有没有改过 */
function profileDirty(s: Settings): boolean {
  const all = [defaultProfile(), ...(s.writingProfiles ?? [])];
  const p = all.find(x => x.id === (s.writingActive ?? 'default'));
  if (!p) return true;
  const norm = (x: WritingProfile) => JSON.stringify([x.styleGuide, x.guideText.trim(), [...x.presetPicks].sort(), x.extraReq.trim(), Object.entries(x.extraReqBy).filter(([, v]) => v.trim()).sort()]);
  return norm(currentProfile(s, p.id, p.name)) !== norm(p);
}

export function writingView() {
  return (phone: Phone): View => {
    const s = phone.settings;
    const body = h('div', { class: 'sp-app-body sp-settings sp-writing' });
    const area = (val: string, ph: string, set: (v: string) => void, rows = 3) => {
      const ta = h('textarea', { class: 'sp-field', rows, placeholder: ph }) as HTMLTextAreaElement;
      ta.value = val;
      ta.addEventListener('change', () => {
        set(ta.value.slice(0, 6000));
        saveSettings();
        markDirty();
      });
      return ta;
    };
    const bar = h('div', { class: 'sp-set-section sp-wp-bar' });
    let statusEl: HTMLElement | null = null;
    let saveBtnEl: HTMLElement | null = null;
    /** 改了东西：只改提示文字和“保存改动”按钮，不重建按钮（免得点按钮时按钮被换掉、点击丢了） */
    const markDirty = () => {
      const all = [defaultProfile(), ...(s.writingProfiles ?? [])];
      const active = all.find(x => x.id === (s.writingActive ?? 'default')) ?? all[0]!;
      const dirty = profileDirty(s);
      if (statusEl) statusEl.textContent = dirty ? '有改动，还没存进方案' : active.id === 'default' ? '贴人设、不 OOC、不超雄、逻辑正确' : '';
      saveBtnEl?.classList.toggle('sp-hidden', !dirty);
    };
    /** 方案栏：选方案、另存为、保存改动、删除、恢复默认 */
    const drawBar = () => {
      const all = [defaultProfile(), ...(s.writingProfiles ?? [])];
      const active = all.find(x => x.id === (s.writingActive ?? 'default')) ?? all[0]!;
      const dirty = profileDirty(s);
      const sel = h('select', { class: 'sp-set-select', onchange: async (e: Event) => { const p = all.find(x => x.id === (e.target as HTMLSelectElement).value); if (!p) return; if (profileDirty(s) && !(await ask('现在的改动还没存进方案，切换后会丢掉。继续？'))) return void ((e.target as HTMLSelectElement).value = active.id); applyProfile(s, p); saveSettings(); draw(); } }, all.map(p => h('option', { value: p.id, selected: p.id === active.id }, p.name))) as HTMLSelectElement;
      const saveAs = async () => {
        const v = await sheet(phone, '另存为新方案', [{ label: '方案名字', value: active.id === 'default' ? '我的方案' : `${active.name} 2` }], '保存');
        const name = v?.[0]?.trim();
        if (!name) return;
        const p = currentProfile(s, `wp_${Date.now().toString(36)}`, name.slice(0, 16));
        s.writingProfiles = [...(s.writingProfiles ?? []), p];
        s.writingActive = p.id;
        saveSettings();
        drawBar();
        phone.toast('已另存');
      };
      bar.replaceChildren(
        h('div', { class: 'sp-set-title' }, '写法方案'),
        h('div', { class: 'sp-set-row' }, h('span', { class: 'sp-set-label' }, '正在用', (statusEl = h('small', null, dirty ? '有改动，还没存进方案' : active.id === 'default' ? '贴人设、不 OOC、不超雄、逻辑正确' : ''))), sel),
        h(
          'div',
          { class: 'sp-api-row sp-wp-btns' },
          active.id !== 'default' ? (saveBtnEl = h('button', { class: `sp-mini-btn${dirty ? '' : ' sp-hidden'}`, onclick: () => { s.writingProfiles = (s.writingProfiles ?? []).map(p => (p.id === active.id ? currentProfile(s, p.id, p.name) : p)); saveSettings(); drawBar(); phone.toast('已保存'); } }, '保存改动')) : ((saveBtnEl = null), null),
          h('button', { class: 'sp-mini-btn', onclick: () => void saveAs() }, '另存为新方案'),
          active.id !== 'default' ? h('button', { class: 'sp-mini-btn', onclick: async () => { const n = (await sheet(phone, '改名', [{ label: '方案名字', value: active.name }], '保存'))?.[0]?.trim(); if (!n) return; s.writingProfiles = (s.writingProfiles ?? []).map(p => (p.id === active.id ? { ...p, name: n.slice(0, 16) } : p)); saveSettings(); drawBar(); } }, '改名') : null,
          active.id !== 'default' ? h('button', { class: 'sp-mini-btn sp-danger', onclick: async () => { if (!(await ask(`删除方案「${active.name}」？`))) return; s.writingProfiles = (s.writingProfiles ?? []).filter(p => p.id !== active.id); applyProfile(s, defaultProfile()); saveSettings(); draw(); } }, '删除') : null,
          h('button', { class: 'sp-mini-btn', onclick: async () => { if (!(await ask('恢复默认？基础要求换回内置的，预设条目和额外要求清空。已存的方案不受影响。'))) return; applyProfile(s, defaultProfile()); saveSettings(); draw(); } }, '恢复默认'),
        ),
      );
    };
    const draw = () => {
      drawBar();
      const list = presetList();
      const picks = new Set(s.presetPicks ?? []);
      const pickRow = (e: { id: string; name: string; text: string; risky: boolean }) => {
        const on = picks.has(e.name);
        return h(
          'div',
          { class: 'sp-set-row sp-preset-row' },
          h('span', { class: 'sp-set-label' }, e.name, h('small', null, e.text.replace(/\s+/g, ' ').slice(0, 60))),
          switchEl(on, v => {
            if (v) picks.add(e.name);
            else picks.delete(e.name);
            s.presetPicks = [...picks];
            saveSettings();
            markDirty();
          }),
        );
      };
      const safe = list?.filter(e => !e.risky) ?? [];
      const risky = list?.filter(e => e.risky) ?? [];
      const missing = [...picks].filter(n => !list?.some(e => e.name === n));
      const layer = (title: string, note: string, ...inner: (HTMLElement | null)[]) => h('details', { class: 'sp-set-adv sp-layer' }, h('summary', null, title, h('small', null, note)), ...inner);
      const guide = area(s.styleGuideText?.trim() || STYLE_GUIDE, '', v => (s.styleGuideText = v.trim() === STYLE_GUIDE ? '' : v), 10);
      body.replaceChildren(
        bar,
        h(
          'div',
          { class: 'sp-set-section' },
          h('div', { class: 'sp-set-title' }, '基础要求'),
          h('div', { class: 'sp-set-row' }, h('span', { class: 'sp-set-label' }, '每次请求都带上', h('small', null, s.styleGuideText?.trim() ? '用的是你改过的' : '用的是内置的')), switchEl(s.styleGuide !== false, v => ((s.styleGuide = v), saveSettings(), markDirty()))),
          h('details', { class: 'sp-set-adv' }, h('summary', null, '看看 / 改写'), h('div', { class: 'sp-set-row sp-set-block' }, guide), h('div', { class: 'sp-api-row' }, h('button', { class: 'sp-mini-btn', onclick: () => ((s.styleGuideText = ''), saveSettings(), draw()) }, '换回内置的'))),
        ),
        h(
          'div',
          { class: 'sp-set-section' },
          h('div', { class: 'sp-set-title' }, '从酒馆预设带上'),
          h('p', { class: 'sp-set-note' }, '勾选当前预设里的条目，每次请求都会带上。宏会展开，变量操作会去掉；切换预设后按名字对应。'),
          ...(list === null
            ? [h('p', { class: 'sp-set-note' }, '当前不是 Chat Completion 预设，读不到条目。')]
            : list.length
              ? [
                  ...safe.map(pickRow),
                  risky.length
                    ? h('details', { class: 'sp-set-adv' }, h('summary', null, `格式、思维链、字数、状态栏类（${risky.length} 条，不建议）`), h('p', { class: 'sp-set-note' }, '小手机要的是 JSON，带上这些容易解析失败。'), ...risky.map(pickRow))
                    : null,
                ]
              : [h('p', { class: 'sp-set-note' }, '当前预设没有可选的条目。')]),
          missing.length ? h('p', { class: 'sp-set-note' }, `当前预设里找不到：${missing.join('、')}（切回原来的预设就会生效）`) : null,
        ),
        h(
          'div',
          { class: 'sp-set-section' },
          h('div', { class: 'sp-set-title' }, '额外要求'),
          h('div', { class: 'sp-set-row sp-set-block' }, area(s.extraReq ?? '', '所有 App 都用，比如：不用颜文字', v => (s.extraReq = v))),
          h(
            'details',
            { class: 'sp-set-adv', ...(Object.values(s.extraReqBy ?? {}).some(Boolean) ? { open: true } : {}) },
            h('summary', null, '只给某个 App 的（进阶）'),
            ...FEATS.map(f => h('label', { class: 'sp-label' }, f.label, area(s.extraReqBy?.[f.key] ?? '', '只用在这个 App', v => ((s.extraReqBy ??= {}), (s.extraReqBy[f.key] = v)), 2))),
          ),
        ),
        h(
          'div',
          { class: 'sp-set-section' },
          h('div', { class: 'sp-set-title' }, '提示词怎么拼'),
          layer('一 · 共用规则', '人设、关系、隐私、时间', h('pre', { class: 'sp-gl-pre' }, SHARED_RULES)),
          layer('二 · 写法方案', '就是上面这些'),
          layer('三 · 各 App 的规则', `${Object.keys(FEATURE_RULES).length} 个`, ...Object.entries(FEATURE_RULES).map(([k, v]) => h('details', { class: 'sp-set-adv' }, h('summary', null, k), h('pre', { class: 'sp-gl-pre' }, v)))),
          layer('四 · 输出格式', '程序要读的结构，不能改'),
        ),
      );
    };
    draw();
    const el = h('div', { class: 'sp-app-screen' }, nav(phone, '写法方案', h('button', { class: 'sp-nav-text', onclick: draw }, '重新读取')), body);
    return { el };
  };
}
