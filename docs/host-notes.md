# 宿主接口核实记录（2026-12-05）

- SillyTavern: release 分支 1.19.1（commit 82b64a4，2026-11-19）
- 酒馆助手 JS-Slash-Runner: 4.13.0（commit 8459f8a，2026-12-04）

## SillyTavern（SillyTavern.getContext()）
- chatMetadata 是当前聊天的 chat_metadata 引用，切换聊天后对象会被替换 → 每次使用都重新 getContext()。
- saveMetadata() = saveChatConditional()：内部吞掉异常（只 console.error + toastr），不能据此判断保存成功。
  → 插件提交后通过 /api/chats/get（或 /api/chats/group/get）回读文件头的 chat_metadata.stphone.rev 确认。
- chat_metadata.integrity：每个聊天文件一个 UUID，服务器保存时校验，天然防多窗口覆盖；
  新建分支/书签时生成新的 integrity，并复制整个 chat_metadata（不按楼层裁剪）。
  → 存档记录 boundIntegrity；不一致即视为“复制而来”，分配新存档 ID、记录谱系、按楼层锚点失效不存在的事件。
- 事件：GENERATION_STARTED(type, opts, dryRun) 在拼 prompt 前 await，可在此 setExtensionPrompt 注入；
  type 为 quiet 的忽略。MESSAGE_RECEIVED(messageId, type) 流式结束后触发。
  MESSAGE_SWIPED / MESSAGE_DELETED / MESSAGE_EDITED / CHAT_CHANGED 用于失效与重算。
- generateRaw({prompt, systemPrompt, ...})：复用当前连接，不触发 GENERATION_STARTED / MESSAGE_RECEIVED，
  不会递归触发插件；GENERATION_STOPPED 会中止它。
- setExtensionPrompt(key, value, position, depth, scan, role)：position 1 = IN_CHAT 指定深度。

## 酒馆助手
- 在主窗口设置 globalThis.TavernHelper（getVariables / replaceVariables 等）。
- 消息变量：chat[i].variables[swipe_id]；MVU 数据在其中的 stat_data。
- MVU 全局对象由 MVU 脚本通过 initializeGlobal('Mvu') 挂到 window.Mvu，事件 global_Mvu_initialized。
- 默认方案只需“读取”最新楼层 stat_data 做显示，可直接读 chat 数组，酒馆助手缺失时也能工作。

## 云端测试限制
- 本环境无法访问 npm 仓库，不能在云端安装运行 SillyTavern；
  数据核心用 node:test 单元测试，宿主集成需在真实酒馆中实测。
