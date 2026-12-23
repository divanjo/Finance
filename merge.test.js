const test=require('node:test'), a=require('node:assert');
require('./merge.js'); const {merge3}=globalThis.Merge;
const m=ops=>({'m-2026-12':{ops}});
test('записи с двух устройств объединяются',()=>a.deepEqual(merge3({},m({a:1}),m({b:2})),m({a:1,b:2})));
test('удаление не возвращается',()=>{const base=m({a:{n:1},b:{n:2}});a.deepEqual(merge3(base,m({a:null,b:{n:2}}),base),m({a:null,b:{n:2}}));a.deepEqual(merge3(base,base,{}),{});});
test('категории и пропуски',()=>a.deepEqual(merge3({},{cats:[{id:'1'}],s:['x']},{cats:[{id:'2'}],s:['y']}),{cats:[{id:'1'},{id:'2'}],s:['x','y']}));
test('пустой остаток не затирает заполненный',()=>a.deepEqual(merge3({},{start:null},{start:{cents:5}}),{start:{cents:5}}));
