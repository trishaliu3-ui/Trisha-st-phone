/**
 * SillyTavern 宿主适配。只通过全局 SillyTavern.getContext() 访问酒馆，不直接 import 酒馆内部模块，
 * 避免扩展安装路径不同导致导入失败。接口依据见 docs/host-notes.md。
 */
import { nameForms, sliceFor } from '../core/lore-slice.ts';
import { logGen } from '../core/genlog.ts';
import { extraSystem, presetEntries, type PresetEntry } from '../core/prompt-extra.ts';
import { STYLE_SLOT } from '../core/style.ts';
import { newId, type ChatView } from '../core/archive.ts';
import { callProfile, profileFor, type ApiFeature } from './api.ts';
import { cleanStory, storyMeta } from '../core/storytext.ts';
import { overLimit, recordUsage } from '../core/usage.ts';
import { memoryNotes, memoryText, refreshMemory } from './memory.ts';
import { claimedPromptKeys } from '../core/memory-adapters.ts';
import { BUBBLE_RE, classifyLore, cleanLore, loreTraits, type LoreKind, type MacroNames } from '../core/lore-adapters.ts';

export const FEATURE_LABEL: Record<string, string> = { update: '消息和正文后更新', square: '广场', shop: '商店', people: '导入 / 生成人物', live: '电话、小游戏、收邮件、排课表' };
import type { ApiFeatureKey, Settings } from '../settings.ts';
import type { Persister } from '../core/store.ts';
import type { Anchor, Archive } from '../core/types.ts';

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
  // eslint-disable-next-line no-var
  var SillyTavern: { getContext(): any } | undefined;
}

export const META_KEY = 'stphone';
export const SETTINGS_KEY = 'stphone';
export const INJECT_KEY = 'stphone_state';

export function ctx(): any {
  const st = globalThis.SillyTavern;
  if (!st) throw new Error('没有检测到 SillyTavern');
  return st.getContext();
}

export function hasChat(): boolean {
  const c = ctx();
  return !!c.chatId && (c.characterId !== undefined || !!c.groupId);
}

export function chatKey(): string {
  const c = ctx();
  return c.groupId ? `g:${c.groupId}:${c.chatId}` : `c:${c.characterId}:${c.chatId}`;
}

export function integrity(): string {
  return String(ctx().chatMetadata?.integrity ?? '');
}

/** 给每条楼层盖稳定 ID。放在消息对象顶层（extra 会随回复切换被替换），随聊天文件保存。 */
export function chatView(): ChatView {
  const chat: any[] = ctx().chat ?? [];
  return {
    messages: chat.map(m => {
      if (!m.stphone_mid) m.stphone_mid = newId('m');
      return {
        mid: String(m.stphone_mid),
        swipe: Number(m.swipe_id ?? 0),
        isUser: !!m.is_user,
        isSystem: !!m.is_system,
        text: String(m.mes ?? ''),
      };
    }),
  };
}

export function messageAt(index: number): any {
  return ctx().chat?.[index];
}

/** 酒馆的聊天数组（只读用） */
export function ctxChat(): unknown[] {
  return (ctx().chat ?? []) as unknown[];
}

/** 最近 n 楼的原文（检测正文聊天格式用） */
export function recentRaw(n = 40): string[] {
  const chat = (ctx().chat ?? []) as { mes?: string; is_system?: boolean }[];
  return chat.slice(-n).filter(m => !m.is_system).map(m => String(m.mes ?? ''));
}

/**
 * 玩家手机操作、刷新、回应所依附的楼层：最后一条玩家消息（不区分回复序号）。
 * 重新生成角色回复不会让它们消失；删除到这条玩家消息之前（剧情回退）才会失效。
 */
export function opsAnchor(): Anchor | null {
  const view = chatView();
  for (let i = view.messages.length - 1; i >= 0; i--) {
    const m = view.messages[i];
    if (m && m.isUser && !m.isSystem) return { mid: m.mid };
  }
  const first = view.messages[0];
  return first ? { mid: first.mid } : null;
}

export function replyAnchor(index: number): Anchor | null {
  const m = messageAt(index);
  if (!m || m.is_user || m.is_system) return null;
  chatView();
  return { mid: String(m.stphone_mid), swipe: Number(m.swipe_id ?? 0) };
}

/** 回读服务器上的聊天文件头，确认存档版本确实写入。 */
async function readSavedArchive(): Promise<{ archiveId?: string; rev?: number } | undefined> {
  const c = ctx();
  let res: Response;
  if (c.groupId) {
    res = await fetch('/api/chats/group/get', {
      method: 'POST',
      headers: c.getRequestHeaders(),
      cache: 'no-cache',
      body: JSON.stringify({ id: c.chatId }),
    });
  } else {
    const ch = c.characters?.[c.characterId];
    if (!ch) return undefined;
    res = await fetch('/api/chats/get', {
      method: 'POST',
      headers: c.getRequestHeaders(),
      cache: 'no-cache',
      body: JSON.stringify({ ch_name: ch.name, file_name: c.chatId, avatar_url: ch.avatar }),
    });
  }
  if (!res.ok) throw new Error(`回读失败（${res.status}）`);
  const data = await res.json();
  const header = Array.isArray(data) ? data[0] : undefined;
  return header?.chat_metadata?.[META_KEY];
}

export function makePersister(opts: { verify: () => boolean }): Persister {
  return {
    async save(next: Archive, saveOpts?: { light?: boolean }) {
      const c = ctx();
      const meta = c.chatMetadata;
      if (!meta) throw new Error('当前没有打开的聊天');
      const prev = meta[META_KEY];
      meta[META_KEY] = next;
      try {
        await c.saveMetadata();
        if (ctx().chatMetadata !== meta) throw new Error('保存期间切换了聊天');
        if (opts.verify() && !saveOpts?.light) {
          const saved = await readSavedArchive();
          if (!saved || saved.archiveId !== next.archiveId || saved.rev !== next.rev) {
            throw new Error('聊天文件中没有找到刚保存的手机数据，可能保存失败');
          }
        }
      } catch (e) {
        if (ctx().chatMetadata === meta) meta[META_KEY] = prev;
        throw e;
      }
    },
  };
}

/** 按功能选择 API：设置里选了“备用 API”且已填好时走备用，否则用酒馆的主 API */
export async function generateQuiet(req: { system: string; user: string; feature?: string; tag?: string; retry?: boolean }): Promise<string> {
  const settings = getSettingsRef();
  const feature = req.feature ?? 'update';
  const block = overLimit(settings?.usage, settings?.usageLimit, feature, FEATURE_LABEL[feature] ?? feature);
  if (block) throw new Error(block);
  const prof = profileFor(settings?.api, feature as ApiFeature);
  {
    const add = !settings ? '' : extraSystem({
      styleGuide: settings.styleGuide !== false,
      guideText: settings.styleGuideText ?? '',
      preset: pickedPreset(settings.presetPicks ?? []),
      extra: settings.extraReq ?? '',
      extraFeature: settings.extraReqBy?.[feature as ApiFeatureKey] ?? '',
      ...(settings.budgetMode && settings.budgetMode !== 'custom' ? { budget: settings.budgetMode } : {}),
      feature,
    });
    const text = add.replaceAll('{{user}}', String(ctx().name1 ?? '{{user}}'));
    // 文风层放在共用规则和功能规则之间；没有占位的（导入人物等）就接在最后
    req = req.system.includes(STYLE_SLOT) ? { ...req, system: req.system.replace(STYLE_SLOT, text.trim()).replace(/\n{3,}/g, '\n\n') } : text ? { ...req, system: req.system + text } : req;
  }
  const t0 = Date.now();
  let out: string;
  try {
    out = prof ? await callProfile(prof, req) : String((await ctx().generateRaw({ systemPrompt: req.system, prompt: req.user })) ?? '');
  } catch (e) {
    logGen({ ...(req.tag ? { tag: req.tag } : {}), feature, at: t0, ms: Date.now() - t0, system: req.system, user: req.user, raw: '', error: (e as Error).message || '已中止', ...(req.retry ? { retry: true } : {}) });
    throw e;
  }
  logGen({ ...(req.tag ? { tag: req.tag } : {}), feature, at: t0, ms: Date.now() - t0, system: req.system, user: req.user, raw: out, ...(req.retry ? { retry: true } : {}) });
  if (settings) {
    settings.usage ??= { days: {} };
    recordUsage(settings.usage, feature, req.system.length + req.user.length + out.length);
    saveSettings();
  }
  return out;
}

/** 当前酒馆预设里能选的条目（只有 Chat Completion 预设有） */
export function presetList(): PresetEntry[] | null {
  const prompts = ctx().chatCompletionSettings?.prompts;
  if (!Array.isArray(prompts)) return null;
  return presetEntries(prompts);
}

/** 已勾选的条目：按名字找，宏用酒馆展开 */
function pickedPreset(picks: string[]): { name: string; text: string }[] {
  if (!picks.length) return [];
  const list = presetList() ?? [];
  const sub = ctx().substituteParams;
  const out: { name: string; text: string }[] = [];
  for (const name of picks) {
    const e = list.find(x => x.name === name) ?? list.find(x => x.id === name);
    if (!e) continue;
    let text = e.text;
    try {
      if (typeof sub === 'function') text = String(sub(text));
    } catch {
      /* 宏展开失败就用原文 */
    }
    text = text.trim();
    if (text) out.push({ name: e.name, text });
  }
  return out;
}

function getSettingsRef(): Settings | undefined {
  return ctx().extensionSettings?.[SETTINGS_KEY] as Settings | undefined;
}

/** 注入到主模型的手机状态。position 1 = 聊天内指定深度，role 0 = system。 */
export function setInjection(text: string, depth: number): void {
  const c = ctx();
  const value = text ? text.replaceAll('{{user}}', String(c.name1 ?? '{{user}}')) : '';
  c.setExtensionPrompt(INJECT_KEY, value, 1, depth, false, 0);
}

export function names(): { user: string; char: string } {
  const c = ctx();
  return { user: String(c.name1 ?? '我'), char: String(c.name2 ?? '') };
}

/** 角色卡、人设和世界书的摘录，按字数上限截断。 */
export function loreExcerpt(limit = 2500): string {
  const c = ctx();
  let fields: any = {};
  try {
    fields = c.getCharacterCardFields?.() ?? {};
  } catch {
    fields = {};
  }
  // 角色描述很长时不能把 {{user}} 人设挤掉：人设先留出位置，剩下的给角色
  const cut = (t: string, n: number) => (t.length > n ? `${t.slice(0, n)}…` : t);
  const persona = fields.persona ? `【{{user}} 人设】${cut(String(fields.persona), Math.round(limit * 0.3))}` : '';
  const rest = Math.max(400, limit - persona.length);
  const char = [fields.description && `【角色】${fields.description}`, fields.personality && `【性格】${fields.personality}`, fields.scenario && `【场景】${fields.scenario}`].filter(Boolean).join('\n');
  return [cut(char, rest), persona].filter(Boolean).join('\n');
}

let storyBrief = false;
/** 手机少带正文原文：打开后交给手机这边模型的提示里不放最近几楼正文（你的模型因为正文内容拒绝时用） */
export function setStoryBrief(on: boolean): void {
  storyBrief = on;
}
export function isStoryBrief(): boolean {
  return storyBrief;
}

export function recentStory(beforeIndex: number, count = 6, perMessage = 600): { speaker: string; text: string }[] {
  if (storyBrief) return [{ speaker: '（说明）', text: '正文原文没有交给手机。只按剧情时间、地点、人物资料和手机里已有的记录来判断。' }];
  const chat: any[] = ctx().chat ?? [];
  const out: { speaker: string; text: string }[] = [];
  for (let i = Math.min(beforeIndex, chat.length) - 1; i >= 0 && out.length < count; i--) {
    const m = chat[i];
    if (!m || m.is_system) continue;
    // 只要正文：思考过程、状态栏、伏笔、选项不发给小手机的模型（会剧透，也浪费额度）
    const raw = String(m.mes ?? '');
    const t = cleanStory(raw) || storyMeta(raw).summary || '';
    if (!t) continue;
    out.unshift({ speaker: String(m.name ?? (m.is_user ? '玩家' : '角色')), text: t.length > perMessage ? `${t.slice(0, perMessage)}…` : t });
  }
  return out;
}

export function lastUserTextBefore(index: number): string | undefined {
  const chat: any[] = ctx().chat ?? [];
  for (let i = index - 1; i >= 0; i--) {
    const m = chat[i];
    if (m?.is_user && !m.is_system) return cleanStory(String(m.mes ?? ''));
  }
  return undefined;
}

export function getSettings<T extends object>(defaults: T): T {
  const c = ctx();
  const all = c.extensionSettings;
  const cur = all[SETTINGS_KEY];
  all[SETTINGS_KEY] = deepMerge(structuredClone(defaults), cur ?? {});
  return all[SETTINGS_KEY] as T;
}

export function saveSettings(): void {
  ctx().saveSettingsDebounced();
}

function deepMerge<T>(base: T, over: any): T {
  if (!over || typeof over !== 'object' || Array.isArray(over)) return base;
  const out: any = base;
  for (const [k, v] of Object.entries(over)) {
    if (v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object') out[k] = deepMerge(out[k], v);
    else if (v !== undefined) out[k] = v;
  }
  return out;
}

// ---------- 世界书 ----------

export interface LoreEntry {
  book: string;
  title: string;
  keys: string[];
  /** 已洗掉模板写法（EJS、酒馆宏）的原文，见 core/lore-adapters.ts */
  content: string;
  /** 常驻条目 */
  constant?: boolean;
  /** 按洗之前的原文认出来的条目类别 */
  kind?: LoreKind;
  /** 按洗之前的原文认出来的写法（lore-adapters 的 id），兼容检查用 */
  traits?: string[];
}

function entriesOf(book: string, data: any): LoreEntry[] {
  const raw = data?.entries;
  const list: any[] = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? Object.values(raw) : [];
  return list
    .filter(e => e && !e.disable && e.enabled !== false && String(e.content ?? '').trim())
    .map(e => ({
      book,
      title: String(e.comment ?? e.name ?? ''),
      keys: (Array.isArray(e.key) ? e.key : Array.isArray(e.keys) ? e.keys : []).map(String),
      content: String(e.content ?? ''),
      ...(e.constant ? { constant: true } : {}),
    }))
    .map(e => {
      const kind = classifyLore(e);
      const traits = loreTraits(e);
      const content = cleanLore(e.content, macroNames());
      return { ...e, kind, traits, content };
    })
    .filter(e => e.content.trim());
}

/** 酒馆宏 {{user}} / {{char}} 换成的名字 */
function macroNames(): MacroNames {
  try {
    const c = ctx();
    return { user: String(c.name1 ?? '') || undefined, char: String(c.name2 ?? '') || undefined } as MacroNames;
  } catch {
    return {};
  }
}

/** 当前聊天相关的角色卡（单人聊天为当前角色，群聊为所有成员） */
function currentCharacters(): any[] {
  const c = ctx();
  if (c.groupId) {
    const g = (c.groups ?? []).find((x: any) => x.id === c.groupId);
    const members: string[] = g?.members ?? [];
    return (c.characters ?? []).filter((ch: any) => members.includes(ch.avatar));
  }
  const ch = c.characters?.[c.characterId];
  return ch ? [ch] : [];
}

/**
 * 读取与当前聊天有关的世界书条目：角色卡内嵌世界书、角色绑定的主世界书和附加世界书、聊天世界书。
 * 读不到的来源跳过（不同版本的酒馆和酒馆助手接口略有差异）。
 */
export async function loreEntries(): Promise<LoreEntry[]> {
  const c = ctx();
  const out: LoreEntry[] = [];
  const names = new Set<string>();
  for (const ch of currentCharacters()) {
    const embedded = ch?.data?.character_book;
    if (embedded) out.push(...entriesOf(embedded.name || `${ch.name} 内嵌世界书`, embedded));
    const primary = ch?.data?.extensions?.world;
    if (primary) names.add(String(primary));
  }
  const chatBook = c.chatMetadata?.world_info;
  if (chatBook) names.add(String(chatBook));
  try {
    const th = (globalThis as any).TavernHelper;
    const r = th?.getCharWorldbookNames?.('current');
    if (r?.primary) names.add(String(r.primary));
    for (const n of r?.additional ?? []) names.add(String(n));
  } catch {
    /* 没装酒馆助手或接口不同 */
  }
  for (const name of names) {
    // 内嵌世界书导入后通常和主世界书是同一本，避免重复
    try {
      const data = await c.loadWorldInfo?.(name);
      if (data) out.push(...entriesOf(name, data));
    } catch (e) {
      console.warn('[stphone] 读取世界书失败', name, e);
    }
  }
  const seen = new Set<string>();
  return out.filter(e => {
    const k = `${e.title}|${e.content.slice(0, 80)}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** 输出格式、状态栏、美化、数据表、MVU 变量、气泡格式之类的条目：不是设定，读人物和摘设定时跳过 */
export function isFormatEntry(e: LoreEntry): boolean {
  const k = e.kind ?? classifyLore(e);
  return k === 'format' || k === 'mvu' || k === 'bubble';
}

/** 世界书里的记忆 / 总结条目（例如数据库插件导出的“纪要”） */
export function isMemoryEntry(e: LoreEntry): boolean {
  return (e.kind ?? classifyLore(e)) === 'memory';
}

let loreMemory = '';
/** 设定类的世界书条目（不含格式、状态栏、记忆），读人物原文用 */
let loreCache: LoreEntry[] = [];
/** 上一次 refreshLoreMemory 读到的所有条目（兼容检查用，不用再等一次世界书读取） */
let allLoreCache: LoreEntry[] = [];

export function cachedLoreEntries(): LoreEntry[] {
  return allLoreCache;
}

/** 世界书里这个人的条目原文：标题或关键词对得上名字 / 别名的第一条（字数有上限） */
let otherNames: string[] = [];
/** 人物列表里所有人的名字（切多人条目时用来判断“下一个人的小标题”） */
export function setLoreNames(all: string[][]): void {
  otherNames = all.flat();
}

/**
 * 世界书里关于这个人的原文：
 * - 专门写 TA 的条目（标题 / 关键词是 TA 的名字）整条拿；
 * - 几个人写在一起的条目（内容里提到 TA），只切出属于 TA 的那一段（见 lore-slice）。
 */
export function personLore(p: { name: string; aliases: string[] }, limit = 800): string {
  const names = nameForms(p.name, p.aliases);
  if (!names.length) return '';
  const own = loreCache.filter(e => names.some(n => e.title === n || e.keys.includes(n) || e.title.includes(n) || e.keys.some(k => k.includes(n))));
  const others = otherNames.filter(n => !names.includes(n));
  const shared = loreCache.filter(e => !own.includes(e) && names.some(n => e.content.includes(n)));
  const parts = [
    ...own.map(e => e.content.replace(/\s+/g, ' ').trim()),
    ...shared.map(e => {
      const sec = sliceFor(e.content, names, others).replace(/\n\s*/g, ' / ');
      return sec ? `（${e.title || '世界书'}）${sec}` : '';
    }),
  ].filter(Boolean);
  const t = parts.join('｜');
  return t.length > limit ? `${t.slice(0, limit)}…` : t;
}

/** 读一次世界书里的记忆条目，留给 memoryExcerpt 用（世界书读取是异步的，所以先缓存） */
let bubbleLore: string[] = [];

/**
 * 有没有别的东西在画正文里的聊天气泡：世界书里的气泡格式条目、酒馆正则、酒馆助手脚本里名字带“气泡”的。
 * 有的话返回它的名字，小手机就不在正文里重复画。
 */
export function bubbleRenderer(): string | null {
  if (bubbleLore.length) return `世界书「${bubbleLore[0]}」`;
  try {
    const es = ctx().extensionSettings as Record<string, unknown>;
    const regex = (es.regex as { scriptName?: string; disabled?: boolean }[] | undefined) ?? [];
    const r = regex.find(x => !x.disabled && BUBBLE_RE.test(x.scriptName ?? ''));
    if (r) return `正则「${r.scriptName}」`;
    // 酒馆助手脚本：不知道确切的存法，按名字找一层层找（最多 5 层）
    const seen = new Set<unknown>();
    const walk = (o: unknown, depth: number): string | null => {
      if (!o || typeof o !== 'object' || depth > 5 || seen.has(o)) return null;
      seen.add(o);
      const rec = o as Record<string, unknown>;
      if (typeof rec.name === 'string' && BUBBLE_RE.test(rec.name) && rec.enabled !== false && ('content' in rec || 'type' in rec)) return rec.name;
      for (const v of Array.isArray(o) ? o : Object.values(rec)) {
        const hit = walk(v, depth + 1);
        if (hit) return hit;
      }
      return null;
    };
    for (const k of Object.keys(es)) {
      if (!/tavern|helper|script|th_/i.test(k)) continue;
      const hit = walk(es[k], 0);
      if (hit) return `脚本「${hit}」`;
    }
  } catch {
    /* 读不到就当没有 */
  }
  return null;
}

export async function refreshLoreMemory(limit = 2400): Promise<void> {
  try {
    const all = await loreEntries();
    allLoreCache = all;
    loreCache = all.filter(e => !isFormatEntry(e) && !isMemoryEntry(e));
    bubbleLore = all.filter(e => BUBBLE_RE.test(e.title)).map(e => e.title);
    await refreshMemory(all);
    // 数据库插件的纪要已经按时间整理过了，这里只收其他来源的记忆 / 总结条目
    const list = all.filter(isMemoryEntry).filter(e => !/^TavernDB-ACU/i.test(e.title));
    const pieces: string[] = [];
    let total = 0;
    // 越后面的越新：从后往前取
    for (const e of [...list].reverse()) {
      const piece = e.content.trim().slice(0, 600);
      if (total + piece.length > limit) break;
      pieces.unshift(piece);
      total += piece.length;
    }
    loreMemory = pieces.join('\n');
  } catch {
    loreMemory = '';
  }
}

/** 角色卡全文字段（导入人物用，比 loreExcerpt 更完整） */
export function characterCards(limitEach = 3000): { name: string; text: string }[] {
  return currentCharacters().map((ch: any) => {
    const d = ch?.data ?? ch;
    const text = [d.description && `【描述】${d.description}`, d.personality && `【性格】${d.personality}`, d.scenario && `【场景】${d.scenario}`, d.first_mes && `【开场白】${d.first_mes}`]
      .filter(Boolean)
      .join('\n');
    return { name: String(ch.name ?? ''), text: text.length > limitEach ? `${text.slice(0, limitEach)}…` : text };
  });
}

export function personaText(): string {
  try {
    return String(ctx().getCharacterCardFields?.()?.persona ?? '');
  } catch {
    return '';
  }
}

/**
 * 其他插件（剧情总结、长期记忆、向量记忆、作者注释等）注入给正文的内容。
 * 酒馆把所有扩展注入都放在 extensionPrompts 里，这里统一读取，不需要逐个适配插件。
 */
export function memoryExcerpt(limit = 3000, each = 1500, now: number | null = null): string {
  const mem = memoryText(now, Math.round(limit * 0.6));
  let prompts: Record<string, any> = {};
  try {
    prompts = ctx().extensionPrompts ?? {};
  } catch {
    return '';
  }
  const parts: string[] = [];
  let total = 0;
  // 认得的记忆插件（酒馆自带总结、向量记忆）由适配器整理、标上来源；其余扩展注入照原样收
  const claimed = claimedPromptKeys();
  for (const piece of memoryNotes(Math.round(limit * 0.6), each)) {
    parts.push(piece);
    total += piece.length;
  }
  for (const [key, p] of Object.entries(prompts)) {
    if (key === INJECT_KEY || claimed.has(key)) continue;
    const v = String(p?.value ?? '').trim();
    if (!v) continue;
    const piece = v.length > each ? `${v.slice(0, each)}…` : v;
    if (total + piece.length > limit) break;
    parts.push(piece);
    total += piece.length;
  }
  if (loreMemory && !parts.some(p => p.includes(loreMemory.slice(0, 40)))) parts.push(`（世界书里的记忆 / 纪要）\n${loreMemory.slice(0, Math.max(600, limit - total))}`);
  if (mem) parts.unshift(mem);
  return parts.join('\n---\n');
}

// ---------- MVU 变量 ----------

/** 某一楼的 MVU 变量（stat_data）；读不到返回 null */
export function mvuData(index: number): any {
  try {
    const th = (globalThis as any).TavernHelper;
    const v = th?.getVariables?.({ type: 'message', message_id: index });
    if (v?.stat_data) return v.stat_data;
  } catch {
    /* 没装酒馆助手，或接口不同 */
  }
  const m = messageAt(index);
  const v = m?.variables?.[Number(m?.swipe_id ?? 0)];
  return v?.stat_data ?? null;
}

/** MVU 的值常是 [值, 说明]；取出可读的文字 */
function plain(v: unknown): string | null {
  if (Array.isArray(v)) return plain(v[0]);
  if (typeof v === 'string' || typeof v === 'number') return String(v);
  return null;
}

function byPath(data: any, path: string): string | null {
  let cur = data;
  for (const k of path.split('.').map(x => x.trim()).filter(Boolean)) {
    if (cur === null || typeof cur !== 'object') return null;
    cur = Array.isArray(cur) && !(k in cur) ? cur[0]?.[k] : cur[k];
  }
  return plain(cur);
}

/** 在变量树里按键名找第一个文字值（广度优先，越浅越优先） */
function findKey(data: any, re: RegExp, avoid?: RegExp): string | null {
  const queue: any[] = [data];
  let guard = 0;
  while (queue.length && guard++ < 2000) {
    const cur = queue.shift();
    if (!cur || typeof cur !== 'object') continue;
    for (const [k, v] of Object.entries(cur)) {
      if (re.test(k) && !(avoid && avoid.test(k))) {
        const p = plain(v);
        if (p) return p;
      }
    }
    for (const v of Object.values(cur)) if (v && typeof v === 'object' && !Array.isArray(v)) queue.push(v);
  }
  return null;
}

/**
 * 从 MVU 变量里读剧情时间、地点、天气。设置里填了变量路径（例如 世界.当前时间）就按路径读，
 * 否则按常见的键名自动找（时间 / 日期 / 地点 / 天气 …）。
 */
export function mvuClock(index: number, paths: { time?: string; place?: string; weather?: string }): { text: string; place?: string; city?: string; weather?: string } | null {
  const data = mvuData(index);
  if (!data) return null;
  const pick = (path: string | undefined, re: RegExp, avoid?: RegExp) => (path?.trim() ? byPath(data, path) : findKey(data, re, avoid));
  const time = pick(paths.time, /^(当前时间|时间|现在时间|current_?time|time|datetime)$/i);
  const date = paths.time?.trim() ? null : findKey(data, /^(当前日期|日期|date|current_?date)$/i);
  const text = [date, time].filter(Boolean).join(' ');
  if (!text) return null;
  const place = pick(paths.place, /^(当前地点|地点|当前位置|位置|所在地|location|place)$/i);
  const weather = pick(paths.weather, /^(天气|当前天气|weather)$/i);
  const city = findKey(data, /^(城市|所在城市|当前城市|city)$/i);
  return { text, ...(place ? { place } : {}), ...(city ? { city } : {}), ...(weather ? { weather } : {}) };
}
