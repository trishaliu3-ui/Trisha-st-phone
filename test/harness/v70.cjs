// 0.70：适配层（任务 5.0b）。世界书里有 EJS 模板、酒馆宏、MVU 变量条目；酒馆自带总结和向量记忆有内容。
// 从正文更新一次，看发给模型的提示词：人物设定是洗干净的、MVU 变量没混进来、总结和向量记忆标了来源。
// 用法：NODE_PATH=/opt/npm-tools/node_modules node test/harness/v70.cjs <截图目录>/
const { chromium } = require('playwright');
const { serve } = require('./serve.cjs');
const out = process.argv[2] || './shots/';
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1280, height: 860 } });
  const errs = [];
  p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  p.on('console', m => m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text()) && errs.push(m.text()));
  await p.addInitScript(() => {
    let st;
    Object.defineProperty(window, 'SillyTavern', {
      configurable: true,
      get: () => st,
      set: v => {
        const g = v.getContext;
        v.getContext = () => {
          const c = g();
          const orig = c.loadWorldInfo.bind(c);
          c.loadWorldInfo = async name => {
            const d = await orig(name);
            if (d) {
              d.entries[0] = { comment: '林澈', key: ['林澈'], content: '@@generate_before\n<% if (getvar("stat_data.好感") > 50) { %>林澈对{{user}}很亲近。<% } else { %>林澈：高二（3）班，话少，冷淡但细心。<% } %>{{// 作者备注：别写崩}}口头禅是{{random::随便::都行}}。' };
              d.entries[8] = { comment: '[initvar]变量初始化', key: [], constant: true, content: '林澈:\n  好感度: 12\n  隐藏标记: XYZ_MVU_SECRET' };
              d.entries[9] = { comment: '逻辑', key: [], constant: true, content: '<% setvar("回合", getvar("回合") + 1); %>' };
            }
            return d;
          };
          c.extensionPrompts = {
            '1_memory': { value: '[Summary: 注入里的旧总结]' },
            '3_vectors': { value: 'Past events:\n林澈上周在天台把伞借给了小雨' },
            '2_floating_prompt': { value: '作者注释：今天下雨' },
          };
          return c;
        };
        st = v;
      },
    });
  });
  await serve(p);
  await p.goto('http://127.0.0.1:8765/test/harness/index.html');
  await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(300);
  await p.evaluate(() => {
    window.SillyTavern.getContext().extensionSettings.stphone.guideDone = true;
    window.mock.chat[1].extra = { memory: '楼层里存的总结：两人刚认识，一起放学。' };
  });
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(800);
  const R = {};
  // 第一轮：从正文里认出林澈（加进通讯录），第二轮的提示词才会带上他的世界书设定
  await p.evaluate(() => window.genQueue.push('<stphone_update>' + JSON.stringify({ v: 1, proposals: [
    { ref: 'n1', type: 'person.create', kind: 'new', origin: 'extracted', person: { name: '林澈', summary: '同桌' } },
  ] }) + '</stphone_update>'));
  const round = () => p.evaluate(async () => {
    const es = window.SillyTavern.getContext().eventSource;
    await es.emit('generation_started', 'normal', {}, false);
    window.mock.chat.push({ name: '我', is_user: true, mes: '一起回家吧' });
    window.mock.chat.push({ name: '青川高中', is_user: false, swipe_id: 0, mes: '林澈点点头，掏出手机看了一眼。' });
    window.renderChat();
    void es.emit('message_received', window.mock.chat.length - 1, 'normal');
  });
  await round(); await p.waitForTimeout(2500);
  await round(); await p.waitForTimeout(2500);
  const all = await p.evaluate(() => [...window.prompts, ...(window.systems || []), ...window.injections].join('\n\n=====\n\n'));
  require('fs').mkdirSync(out, { recursive: true });
  require('fs').writeFileSync(out + 'v70-prompts.txt', all);
  R.prompts = await p.evaluate(() => window.prompts.length);
  R.cleanPerson = /林澈：高二（3）班，话少，冷淡但细心/.test(all) && /口头禅是随便/.test(all);
  R.userMacro = /林澈对小雨很亲近/.test(all);
  R.noTemplate = !/<%|%>|@@generate|\{\{\/\/|作者备注/.test(all);
  R.noMvu = !/XYZ_MVU_SECRET/.test(all);
  R.summary = /（酒馆自带总结）\n楼层里存的总结/.test(all) && !/注入里的旧总结|\[Summary:/.test(all);
  R.vectors = /（酒馆向量记忆（召回的旧楼层））\n林澈上周在天台把伞借给了小雨/.test(all) && !/Past events/.test(all);
  R.otherPrompt = /作者注释：今天下雨/.test(all);
  R.errs = errs;
  console.log(JSON.stringify(R, null, 1));
  await b.close();
})();
