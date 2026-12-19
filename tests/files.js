const assert=require('node:assert/strict'),vm=require('node:vm');
const src=require('node:fs').readFileSync('portable/bridge.js','utf8');
const select=vm.runInNewContext(src.slice(src.indexOf('  const library='),src.indexOf('  function chunks('))+';eligibleFiles',{MiB:1024**2});
const files=[...Array(2200).fill({name:'.hidden.txt',size:1}),...Array(2010).fill({name:'orchard.md',size:15})];
const result=select(files);
assert.equal(result.selected.length,2000);assert.equal(result.filtered,2200);assert.equal(result.capped,10);
const counts=vm.runInNewContext(src.slice(src.indexOf('  function selectionCounts('),src.indexOf('  function chunks('))+';selectionCounts');
assert.equal(counts(4210,2200,10,1010),'4,210 selected · 2,200 filtered · 10 over the file cap · 1,010 unreadable or over the memory limit');
