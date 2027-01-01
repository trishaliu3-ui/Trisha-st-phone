/**
 * 6.4 尺度分档：人物资料页里的“TA 是成年人”开关（设计见 docs/尺度分档设计.md）。
 * 只有设置里的尺度是暧昧 / 放开时才出现；保守时资料页和原来一样。
 */
import { effectiveTier, TIER_NAMES, tierStatus } from '../core/content-tier.ts';
import { personaOf } from '../core/persona.ts';
import type { Archive } from '../core/types.ts';
import { personLore } from '../host/st.ts';
import { h, switchEl } from './dom.ts';
import type { Phone } from './phone.ts';

export function tierBlock(phone: Phone, personId: string, rerender: () => void): HTMLElement | null {
  const tier = effectiveTier(phone.settings);
  const a = phone.app.state as Archive | null;
  const p = a?.people[personId];
  if (tier === 'safe' || !a || !p || p.wall) return null;
  let lore = '';
  try {
    lore = personLore(p);
  } catch {
    lore = '';
  }
  const cur = personaOf(a, phone.app.chat(), personId);
  const st = tierStatus({ ...p, summary: [p.summary, cur.summary].join('\n'), speechStyle: [p.speechStyle ?? '', cur.speechStyle].join('\n') }, lore);
  const note = st.ok
    ? `“${TIER_NAMES[tier]}”尺度对 TA 生效：只在你们一对一的私聊、电话、信件里；群聊、朋友圈、广场照常。`
    : p.adult === true
      ? st.reason
      : `你确认 TA 是成年人后，“${TIER_NAMES[tier]}”尺度才对 TA 生效。资料里看得出是未成年的，打开了也按保守。`;
  return h(
    'div',
    { class: 'sp-tier-block' },
    h('div', { class: 'sp-section-title sp-pad' }, '尺度'),
    h(
      'div',
      { class: 'sp-cells sp-grouped' },
      h(
        'div',
        { class: 'sp-cell sp-cell-row sp-tier-row' },
        h('span', { class: 'sp-cell-text' }, 'TA 是成年人'),
        switchEl(p.adult === true, v => void phone.app.updatePerson(personId, { adult: v }).then(() => rerender())),
      ),
    ),
    h('p', { class: `sp-hint sp-pad sp-tier-note${st.ok ? ' sp-tier-on' : ''}` }, note),
  );
}
