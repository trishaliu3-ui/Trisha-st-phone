// 角色卡里写明的别名（英文名、昵称、外号）
/** 从角色卡原文里直接找英文名、昵称、外号、别名（不靠模型） */
export function cardAliases(text: string): string[] {
  const out: string[] = [];
  const add = (v: string) => {
    for (const x of v.split(/[,，、/|;；]+/)) {
      const t = x.replace(/[\[\]"'“”「」()（）]/g, '').trim();
      if (t && t.length <= 30) out.push(t);
    }
  };
  for (const m of text.matchAll(/^\s*(?:english_name|english name|英文名|full_name|全名)\s*[:：]\s*(.+)$/gim)) {
    const v = m[1]!.trim();
    add(v);
    // 英文全名也把名字单独加上（Flynn Harlow → Flynn）
    const first = v.split(/\s+/)[0];
    if (first && /^[A-Za-z]{2,}$/.test(first)) out.push(first);
  }
  for (const m of text.matchAll(/^\s*(?:nickname|nicknames|aliases?|别名|昵称|外号|称呼)\s*[:：]\s*(.+)$/gim)) add(m[1]!);
  return [...new Set(out)].slice(0, 10);
}
