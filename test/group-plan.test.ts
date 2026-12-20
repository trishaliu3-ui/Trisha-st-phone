// 任务 4.1：按世界观建群——认地方、认具体的班级宿舍球队、给建议、建议拉谁
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { freshIdeas, groupIdeas, guessSetting, isElder, loreUnits, sideGroup, suggestMembers } from '../src/core/group-plan.ts';

const CN_SCHOOL = '林澈是高二（3）班的学生，班主任姓周。他住302宿舍，室友是许宁安。放学后去篮球队训练。同学们都叫他澈哥。';
const WEST = 'Toby Moran is a Year 11 boarder at a boarding school in England. He lives in Hawthorn House with his roommate. He rows for the Rowing team. 他的导师 Mr. Hale 只发邮件。学校 campus 很大，student 都住校，class 是走班制。';
const OFFICE = '托比·莫兰在一家广告公司上班，是市场部的策划。同事们经常加班，经理很严格。「晨光」项目组下周要见客户。下班后和同事去吃饭。';
const ANCIENT = '青云宗是天下第一大宗门。林澈是青云宗内门弟子，师尊是长老。江湖上都知道青云宗的规矩。他还常给京城的兄长寄信。王爷府邸在城东。';

test('认地方：国内中学、欧美、公司、古代、日常', () => {
  assert.equal(guessSetting(CN_SCHOOL, 'modern'), 'school-cn');
  assert.equal(guessSetting(WEST, 'western'), 'school-west');
  assert.equal(guessSetting(OFFICE, 'modern'), 'office');
  assert.equal(guessSetting(ANCIENT, 'ancient'), 'ancient');
  assert.equal(guessSetting('他喜欢猫，周末去看电影。', 'modern'), 'plain');
  assert.equal(guessSetting('她是大二的学生，学院在城北，专业是建筑，室友很吵，辅导员常查寝。', 'modern'), 'college-cn');
  assert.equal(guessSetting('東京の高校。部活は剣道部、先輩に憧れている。2年B組の同学们都很热闹，老师很严，学校很大。LINE 群很吵。', 'modern'), 'school-jp');
});

test('认出具体的班级、宿舍、球队、House、部门、项目、宗门', () => {
  const cn = loreUnits(CN_SCHOOL);
  assert.deepEqual(cn.classes, ['高二（3）班']);
  assert.deepEqual(cn.dorms, ['302宿舍']);
  assert.deepEqual(cn.clubs, ['篮球队']);
  const w = loreUnits(WEST);
  assert.deepEqual(w.grades, ['Year 11']);
  assert.deepEqual(w.houses, ['Hawthorn House']);
  assert.deepEqual(w.clubs, ['Rowing team']);
  const o = loreUnits(OFFICE);
  assert.deepEqual(o.depts, ['市场部']);
  assert.deepEqual(o.projects, ['晨光项目组']);
  const a = loreUnits(ANCIENT);
  assert.deepEqual(a.sects, ['青云宗']);
});

test('国内中学的建议：具体名字在前，有大群也有小群', () => {
  const ideas = groupIdeas('school-cn', CN_SCHOOL);
  const names = ideas.map(x => x.name);
  assert.equal(names[0], '高二（3）班');
  assert.ok(names.includes('302宿舍'));
  assert.ok(names.includes('篮球队'));
  assert.ok(names.includes('高二年级群'));
  assert.ok(names.some(n => n.includes('没有老师')));
  assert.ok(ideas.some(x => x.big) && ideas.some(x => !x.big));
  // 家长群用户不在，不建议
  assert.ok(!names.some(n => n.includes('家长')));
});

test('欧美学校：年级群、House、课程小组、球队、导师小组（导师不进群）', () => {
  const ideas = groupIdeas('school-west', WEST);
  const names = ideas.map(x => x.name);
  assert.ok(names.includes('Year 11 group chat'));
  assert.ok(names.includes('Hawthorn House'));
  assert.ok(names.includes('Rowing team'));
  assert.ok(names.includes('Chem study group'));
  const adv = ideas.find(x => x.key === 'advisor')!;
  assert.ok(adv.noElders);
});

test('公司、古代的建议', () => {
  const o = groupIdeas('office', OFFICE).map(x => x.name);
  assert.ok(o.includes('市场部工作群'));
  assert.ok(o.includes('市场部（没有领导）'));
  assert.ok(o.includes('晨光项目组'));
  const a = groupIdeas('ancient', ANCIENT).map(x => x.name);
  assert.ok(a.includes('青云宗同门'));
  assert.ok(!a.some(n => /王爷|府邸/.test(n)));
});

test('没认出具体名字时给通用的', () => {
  const names = groupIdeas('school-cn', '他是学生，老师很凶，同学很多。').map(x => x.name);
  assert.equal(names[0], '班级群');
  assert.ok(names.includes('宿舍群'));
  assert.ok(groupIdeas('school-cn', '').length <= 8);
});

test('建议拉谁：按一句话设定；小群不拉老师', () => {
  const people = [
    { id: 'a', name: '林澈', summary: '高二（3）班学生，篮球队队长' },
    { id: 'b', name: '许宁安', summary: '林澈的室友，同班同学' },
    { id: 'c', name: '周老师', summary: '高二（3）班班主任，数学老师' },
    { id: 'd', name: '阿姨', summary: '楼下便利店老板娘' },
  ];
  const ideas = groupIdeas('school-cn', CN_SCHOOL);
  const big = ideas.find(x => x.key === 'class')!;
  assert.deepEqual(suggestMembers(big, people), ['a', 'b', 'c']);
  const side = ideas.find(x => x.key === 'class-side')!;
  assert.deepEqual(suggestMembers(side, people), ['a', 'b']);
  const dorm = ideas.find(x => x.key === 'dorm')!;
  assert.deepEqual(suggestMembers(dorm, people), ['b']);
  const club = ideas.find(x => x.name === '篮球队')!;
  assert.deepEqual(suggestMembers(club, people), ['a']);
  assert.ok(isElder(people[2]!));
  assert.ok(!isElder(people[0]!));
});

test('已经有同名的群不再建议（空格括号不算）', () => {
  const ideas = groupIdeas('school-cn', CN_SCHOOL);
  const left = freshIdeas(ideas, ['高二(3)班', ' 302 宿舍 ']).map(x => x.name);
  assert.ok(!left.includes('高二（3）班'));
  assert.ok(!left.includes('302宿舍'));
  assert.ok(left.includes('篮球队'));
});

test('从大群拉小群：去掉老师，人太少不建议', () => {
  const ms = [
    { id: 'a', name: '林澈', summary: '学生' },
    { id: 'b', name: '许宁安', summary: '学生' },
    { id: 'c', name: '周老师', summary: '班主任' },
  ];
  assert.deepEqual(sideGroup('高二（3）班群', ms), { name: '高二（3）班小群', members: ['a', 'b'] });
  assert.equal(sideGroup('两个人', ms.slice(0, 2)), null);
  assert.equal(sideGroup('老师多', [ms[2]!, { id: 'e', name: '王老师', summary: '老师' }, ms[0]!]), null);
});
