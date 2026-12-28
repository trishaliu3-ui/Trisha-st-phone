/**
 * 5.0c 兼容检查页：设置 → 数据与存储 → 问题报告 → 兼容检查。
 * 列出认出来的插件、记忆、世界书写法、预设写法和其他扩展注入，每项写“已适配 / 部分适配 / 没认出”和怎么处理；
 * 有没认出的，最下面给“导出问题报告”。
 */
import { LEVEL_TEXT, compatSummary, type CompatItem } from '../core/compat.ts';
import { compatNow, runCompatCheck } from '../host/compat.ts';
import { h } from './dom.ts';
import type { Phone, View } from './phone.ts';
import { downloadReport } from './report.ts';
import { nav } from './social-views.ts';

const GROUPS: CompatItem['group'][] = ['插件', '记忆', '世界书', '预设', '其他扩展注入'];
const GROUP_NOTE: Record<CompatItem['group'], string> = {
  插件: '',
  记忆: '只读，不改它们的数据',
  世界书: '按条目原文认，数字是条目数',
  预设: '看最近 8 楼正文，数字是楼层数',
  其他扩展注入: '别的扩展给正文加的内容，小手机也会带上',
};

export function compatView(phone: Phone): View {
  const body = h('div', { class: 'sp-app-body sp-settings sp-compat' });
  let alive = true;
  const draw = async (reread = false) => {
    let items: CompatItem[] = [];
    if (reread) body.replaceChildren(h('p', { class: 'sp-set-note' }, '检查中…'));
    try {
      items = reread ? await runCompatCheck() : compatNow();
    } catch {
      items = [];
    }
    if (!alive) return;
    const sum = compatSummary(items);
    body.replaceChildren(
      h(
        'div',
        { class: 'sp-compat-sum', role: 'status' },
        h('b', null, sum.text),
        h('span', { class: 'sp-compat-counts' }, `已适配 ${sum.ok} · 部分适配 ${sum.partial} · 没认出 ${sum.unknown}`),
      ),
      ...GROUPS.filter(g => items.some(i => i.group === g)).map(g => {
        const list = items.filter(i => i.group === g);
        return h(
          'section',
          { class: 'sp-set-section' },
          h('div', { class: 'sp-section-title' }, g, GROUP_NOTE[g] ? h('small', null, ` · ${GROUP_NOTE[g]}`) : null),
          h('div', { class: 'sp-set-group' }, list.map(i =>
            h(
              'div',
              { class: `sp-set-row sp-compat-row is-${i.level}` },
              h('span', { class: 'sp-set-label' }, i.count ? `${i.label}（${i.count}）` : i.label, i.note ? h('small', null, i.note) : null),
              h('span', { class: `sp-compat-tag is-${i.level}` }, LEVEL_TEXT[i.level]),
            ),
          )),
        );
      }),
      h(
        'section',
        { class: 'sp-set-section' },
        h('div', { class: 'sp-set-group' },
        h('button', { class: 'sp-set-row sp-set-link', onclick: () => void draw(true) }, h('span', { class: 'sp-set-label' }, '重新检查', h('small', null, '换了预设、装了插件、切了聊天以后点一下'))),
        sum.unknown || sum.partial
          ? h(
              'button',
              { class: 'sp-set-row sp-set-link', onclick: () => (downloadReport(phone, false), phone.toast('问题报告已导出（在浏览器的下载里）')) },
              h('span', { class: 'sp-set-label' }, '导出问题报告', h('small', null, '里面带着这张检查表，发给开发者就知道要适配什么。不含 API 密钥，也不含正文全文')),
            )
          : null,
        ),
      ),
      h('p', { class: 'sp-set-note' }, '“部分适配”能用，只是有些地方读得不完整；“没认出”的东西照原样读，可能多带一些不是剧情的字。'),
    );
  };
  void draw();
  const el = h('div', { class: 'sp-app-screen' }, nav(phone, '兼容检查'), body);
  return { el, destroy: () => void (alive = false) };
}
