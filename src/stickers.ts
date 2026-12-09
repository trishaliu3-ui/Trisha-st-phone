/** 内置表情：用大号 emoji 呈现，含义给模型看。玩家上传的表情存在设置里（图片在本机素材库）。 */
import type { StickerDef } from './core/wechat.ts';
import type { Settings } from './settings.ts';

export const BUILTIN_STICKERS: (StickerDef & { glyph: string })[] = [
  { id: 'b:ok', meaning: '好的', glyph: '👌' },
  { id: 'b:laugh', meaning: '笑死', glyph: '🤣' },
  { id: 'b:hug', meaning: '抱抱', glyph: '🫂' },
  { id: 'b:cry', meaning: '哭哭', glyph: '😭' },
  { id: 'b:aggrieved', meaning: '委屈', glyph: '🥺' },
  { id: 'b:speechless', meaning: '无语', glyph: '🙄' },
  { id: 'b:angry', meaning: '生气', glyph: '😤' },
  { id: 'b:think', meaning: '思考', glyph: '🤔' },
  { id: 'b:sleepy', meaning: '困了', glyph: '😪' },
  { id: 'b:shy', meaning: '害羞', glyph: '☺️' },
  { id: 'b:love', meaning: '喜欢你', glyph: '🥰' },
  { id: 'b:heart', meaning: '比心', glyph: '🫶' },
  { id: 'b:thanks', meaning: '谢谢', glyph: '🙏' },
  { id: 'b:bye', meaning: '拜拜', glyph: '👋' },
  { id: 'b:party', meaning: '庆祝', glyph: '🎉' },
  { id: 'b:shock', meaning: '震惊', glyph: '😳' },
  { id: 'b:sweat', meaning: '尴尬', glyph: '😅' },
  { id: 'b:goodnight', meaning: '晚安', glyph: '🌙' },
  { id: 'b:coffee', meaning: '摸鱼', glyph: '☕' },
  { id: 'b:strong', meaning: '加油', glyph: '💪' },
];

export function allStickers(settings: Settings): StickerDef[] {
  return [...settings.stickers, ...BUILTIN_STICKERS];
}

export function builtinGlyph(id: string | undefined): string | undefined {
  return BUILTIN_STICKERS.find(s => s.id === id)?.glyph;
}
