/**
 * 问题报告：遇到不对劲时一键导出一个小文件，发给开发者就能看到当时的情况。
 * - 有：版本、设备、酒馆和相关插件、兼容检查（5.0c）、最近 20 次请求的摘要（长度、结果、拦下的原因）、最近的出错、待确认的记录、
 *   存档检查结果、这个聊天的手机存档（手机里的消息、动态等，0.42 起加上，查“数据和剧情对不上”离不开它）、设置。
 * - 没有：API 密钥（去掉）、正文全文和发给模型的原文（只有选“附上请求原文”时才带，方便查提示词问题）。
 */
import { pendingRecords } from '../core/check.ts';
import { LEVEL_TEXT, compatSummary } from '../core/compat.ts';
import { compatNow } from '../host/compat.ts';
import { genLog, humanSummary, recentErrors } from '../core/genlog.ts';
import * as host from '../host/st.ts';
import { VERSION } from '../version.ts';
import type { Phone } from './phone.ts';

function safeSettings(s: unknown): unknown {
  const copy = JSON.parse(JSON.stringify(s ?? {}));
  // 不带 API 密钥和大块的图片数据
  for (const p of copy?.api?.profiles ?? []) if (p && typeof p === 'object') p.key = p.key ? '（已去掉）' : '';
  if (copy?.api) delete copy.api.key;
  for (const k of Object.keys(copy)) if (typeof copy[k] === 'string' && copy[k].length > 2000) copy[k] = `（${copy[k].length} 字，已省略）`;
  delete copy.stickerStore;
  return copy;
}

export function buildReport(phone: Phone, withRaw: boolean): string {
  const app = phone.app;
  const g = globalThis as Record<string, unknown>;
  const st = app.state;
  const out = {
    插件版本: VERSION,
    时间: new Date().toISOString(),
    浏览器: navigator.userAgent,
    屏幕: `${window.innerWidth}×${window.innerHeight} @${window.devicePixelRatio}`,
    设备: { 触屏: 'ontouchstart' in window || navigator.maxTouchPoints > 0, 横屏: window.innerWidth > window.innerHeight, 语言: navigator.language },
    相关插件: {
      酒馆助手: !!g.TavernHelper,
      MVU: !!(g.Mvu ?? g.mvu),
      别的气泡脚本: host.bubbleRenderer() ?? '没检测到',
    },
    兼容检查: (() => {
      try {
        const items = compatNow();
        return { 总结: compatSummary(items).text, 明细: items.map(i => `${LEVEL_TEXT[i.level]}｜${i.group}｜${i.label}${i.count ? `（${i.count}）` : ''}${i.note ? `：${i.note}` : ''}`) };
      } catch (e) {
        return `检查出错：${String(e)}`;
      }
    })(),
    存档: st ? { 记录数: st.events.length, 人物: Object.keys(st.people).length, 联系人: Object.keys(st.contacts).length, 检查: app.checkArchive().map(i => `${i.level}：${i.text}`) } : '没有打开的聊天',
    最近的请求: genLog().map(e => ({
      功能: e.feature,
      时间: new Date(e.at).toLocaleString(),
      用时秒: +(e.ms / 1000).toFixed(1),
      发出字数: e.system.length + e.user.length,
      收到字数: e.raw.length,
      结果: humanSummary(e),
      ...(e.results?.length ? { 明细: e.results.map(r => `${r.type} ${r.outcome}${r.reason ? `：${r.reason}` : ''}`) } : {}),
      ...(withRaw ? { 发出: `${e.system}\n\n${e.user}`, 收到: e.raw } : { 收到开头: e.raw.slice(0, 200) }),
    })),
    最近的出错: recentErrors().map(x => `${new Date(x.at).toLocaleString()} ${x.text}`),
    待确认: st ? pendingRecords(st) : [],
    设置: safeSettings(phone.settings),
    手机存档: st ?? null,
  };
  return JSON.stringify(out, null, 2);
}

export function downloadReport(phone: Phone, withRaw: boolean): void {
  const text = buildReport(phone, withRaw);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = `小手机问题报告-${VERSION}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`;
  document.body.append(a);
  a.click();
  setTimeout(() => (a.remove(), URL.revokeObjectURL(a.href)), 4000);
}
