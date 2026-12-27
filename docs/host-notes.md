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

## 其他 API 经过酒馆转发（2026-12-26 核实，SillyTavern release 分支 commit 591f1eb，2026-12-20）
- 主 API：小手机用 `generateRaw` 复用酒馆当前连接，酒馆里配的反代、密钥、代理都照用，不用插件另外处理。
- 转发接口：`POST /api/backends/chat-completions/generate`，请求头用 `getContext().getRequestHeaders()`（带 CSRF）。`stream: false` 时回 OpenAI 的样子 `{ choices: [{ message: { content } }] }`。
  - OpenAI 兼容：`chat_completion_source: 'custom'`、`custom_url`（到 /v1 为止，酒馆自己拼 `/chat/completions`）、`custom_include_headers`（YAML 文本，JSON 也是合法 YAML）。
    - 不带 `custom_auth` 时走老办法：酒馆先放 `Authorization: Bearer <酒馆保存的“自定义”密钥>`，再用 custom_include_headers 盖上去。
      → 小手机总是自己写 `Authorization`（没填密钥就写空字符串），免得把用户主连接的密钥发到别的地址。
    - 带 `custom_auth`（新版“受管连接”）时不允许在 custom_include_headers 里写 Authorization 等，小手机不带它。
    - 对方出错时酒馆回 200 + `{ error: { message } }`（message 只是 statusText），详细原因在酒馆后台日志。
  - Claude：`chat_completion_source: 'claude'`、`reverse_proxy`（到 /v1 为止，酒馆拼 `/messages`）、`proxy_password` 当密钥（没有就回 400）；要 `max_tokens`；`use_sysprompt: true` 才把 system 放进 system 字段。对方出错时回 500 + `{ error: true }`，不带原因。
  - Gemini：`chat_completion_source: 'makersuite'`、`reverse_proxy`（不带版本号，酒馆拼 `/v1beta/models/<模型>:generateContent?key=<密码>`）、`proxy_password`。对方出错回 500 + 对方的报错 JSON；被拦回 200 + `{ error: { message } }`。
  - Claude、Gemini 的自定义请求头：较新的酒馆认 `additional_parameters.include_headers`（YAML），但不允许改 authorization、x-api-key、x-goog-api-key 等；旧酒馆忽略这一项。
- 模型列表：`POST /api/backends/chat-completions/status`，custom（同上的 custom_url、custom_include_headers）和 makersuite（reverse_proxy、proxy_password）可以；claude 不支持（回 400）。失败时多半回 200 + `{ error: true, data: { data: [] } }`。
- 酒馆的通用跨域代理 `/proxy/<地址>` 要在 config.yaml 里开 `enableCorsProxy`，默认关，所以不用它。
- 浏览器直连 Claude 官方接口要加请求头 `anthropic-dangerous-direct-browser-access: true`；Gemini 直连把密钥放 `x-goog-api-key` 请求头，不放进地址。


## 酒馆自带总结和向量记忆（2026-12-27 核实，SillyTavern release 分支 commit 591f1eb，2026-12-20）
- 总结扩展（public/scripts/extensions/memory）：extensionPrompts 的键是 `1_memory`，注入时套模板（默认 `[Summary: {{summary}}]`）。
  最新一份存在楼层 `chat[i].extra.memory`，酒馆自己从倒数第二楼往前找第一份（getLatestMemoryFromChat）。小手机照这个找法读，楼层里有就优先用楼层里的。
- 向量记忆扩展（public/scripts/extensions/vectors）：聊天向量键 `3_vectors`、资料库键 `4_vectors_data_bank`。
  只在生成时（拼提示词前）才写入，没生成过或关掉时是空的；所以小手机每次拼提示词时现读，不缓存。
- 适配器在 src/core/memory-adapters.ts；它们占用的键在通用的“其他扩展注入”里跳过，免得同一段出现两次。
