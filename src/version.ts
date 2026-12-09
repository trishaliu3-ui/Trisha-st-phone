/** 插件版本（构建时由 build.mjs 从 manifest.json 填进来；测试时没有就是 dev） */
declare const __STPHONE_VERSION__: string | undefined;
export const VERSION: string = typeof __STPHONE_VERSION__ === 'string' ? __STPHONE_VERSION__ : 'dev';
