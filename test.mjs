import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {solve,planAt,validate} from './core.mjs'
import {parse,csv,allocations} from './formats.mjs'

const read=name=>readFileSync(new URL(name,import.meta.url),'utf8')
const launch=parse(read('examples/launch.json'))
const basics=parse(read('examples/basics.json'))
const small={units:2,cap:2,batch:1,low:[0,0],high:[2,2],stores:[[1,2,0],[1,0,2]]}
const top=j=>solve(j).frontier.at(-1)

test('opposite size profiles require two distinct mixes',()=>{
  const {frontier:[one,two]}=solve(small)
  assert.deepEqual([one.missing,one.count,two.missing,two.count],[2,'3',0,'1'])
  assert.deepEqual(two.together,[['1','0'],['0','1']])
})
test('single mix ties are different recipes, not permutations of identical units',()=>{
  for(let i=0;i<3;i++)
    assert.deepEqual(planAt(small,1,String(i+1)),[{stores:[0,1],recipe:[2-i,i]}])
})
test('minimum run blocks the split',()=>{
  const r=top({...small,batch:2})
  assert.deepEqual([r.used,r.count,r.missing],[1,'3',2])
})
test('ties choose fewer mixes and do not count extra partitions',()=>{
  const j={...small,stores:[[5,0,0],[7,0,0],[3,0,0]],cap:3}
  const r=top(j)
  assert.equal(r.count,'3')
  assert.equal(r.used,1)
  assert.equal(r.together[0][2],'3')
})
test('carton numbers weight marginal gains',()=>{
  const j={...small,stores:[[4,8,0],[1,0,2]],cap:1}
  assert.deepEqual(top(j).groups[0].recipe,[2,0])
})
test('local shortage cannot be transferred across stores',()=>{
  const r=top({...small,low:[1,1],high:[1,1]})
  assert.equal(r.missing,2)
  assert.equal(r.count,'1')
})
test('batch is cartons rather than store count',()=>{
  const j={...small,batch:6,stores:[[6,12,0],[2,0,4],[4,0,8]]}
  const r=top(j)
  assert.equal(r.missing,0)
  assert.deepEqual(r.groups[1].stores,[1,2])
})
test('last slot may cover less than a full store multiple',()=>{
  const r=top({...small,stores:[[4,3,5],[5,4,6]]})
  assert.deepEqual([r.used,r.missing,r.count],[1,2,'1'])
})
test('ten-store frontier and canonical report',()=>{
  const r=solve(launch)
  assert.deepEqual(r.frontier.map(x=>x.missing),[52,34,27,24,24])
  assert.equal(r.frontier[4].used,4)
  assert.equal(JSON.stringify(r)+'\n',read('evidence/plan.json'))
})
test('switching plans changes store 7 with unchanged shortage',()=>{
  const r=top({...launch,cap:3})
  assert.equal(r.count,'2')
  assert.deepEqual(r.together[6],['1','1','1','1','0','0','2','1','1','1'])
  for(const [i,group] of ['B','A'].entries()){
    const rows=allocations(launch,planAt(launch,3,String(i+1)))
    assert.equal(rows[6].group,group)
    assert.equal(rows.reduce((s,r)=>s+r.missing,0),27)
    assert.equal(rows.reduce((s,r)=>s+r.excess,0),27)
  }
})
test('CSV includes requested allocation and exact row counts',()=>{
  const report=solve(launch)
  const one=csv(report,3),two=csv(report,3,'2')
  assert.notEqual(one,two)
  assert.equal(two.split('\r\n').length,52)
  assert.ok(two.includes('3,P2,7,A,2,1,3,3,6,0,3'))
})
test('rank bounds and syntax',()=>{
  for(const rank of ['0','4','01','-2','1e1','1.0','',1,null,'9'.repeat(81)])
    assert.throws(()=>planAt(small,1,rank),/rank/)
  for(const k of [0,3,'2',NaN])assert.throws(()=>planAt(small,k,'1'),/cap/)
})
test('8-size unlimited compositions fit the known binomial count',()=>{
  const j={...small,units:48,low:Array(8).fill(0),high:Array(8).fill(48),
    stores:Array.from({length:3},()=>[1,...Array(8).fill(0)])}
  assert.equal(top(j).count,'202927725')
  assert.deepEqual(planAt(j,2,'202927725')[0].recipe,[0,0,0,0,0,0,0,48])
})
test('jump directly across a rank above machine precision',()=>{
  const {job,count}=JSON.parse(read('evidence/benchmark.json')).stress[1]
  const last=planAt(job,6,count),prev=planAt(job,6,String(BigInt(count)-1n))
  assert.notDeepEqual(last,prev)
  for(const groups of [last,prev])
    assert.equal(allocations(job,groups).reduce((s,x)=>s+x.missing,0),378)
})
test('reversing stores preserves all pair counts under relabeling',()=>{
  const r=solve({...basics,stores:[...basics.stores].reverse()})
  solve(basics).frontier.forEach((x,i)=>{
    assert.equal(x.count,r.frontier[i].count)
    assert.deepEqual(x.together.reverse().map(a=>a.reverse()),r.frontier[i].together)
  })
})
test('duplicating all unit volumes scales shortage only',()=>{
  const j={...basics,batch:basics.batch*2,stores:basics.stores.map(r=>r.map(x=>x*2))}
  solve(j).frontier.forEach((r,i)=>{
    const x=solve(basics).frontier[i]
    assert.equal(r.missing,x.missing*2)
    assert.equal(r.count,x.count)
    assert.deepEqual(r.together,x.together)
  })
})
test('reordered input keys produce identical report bytes',()=>{
  const reversed=Object.fromEntries(Object.entries(launch).reverse())
  assert.equal(JSON.stringify(solve(reversed)),JSON.stringify(solve(launch)))
})
test('objects do not share rows with inputs or other caps',()=>{
  const j=structuredClone(launch),r=solve(j)
  j.stores[0][0]++
  assert.deepEqual(r.job,launch)
  r.frontier[4].groups[0].recipe[0]++
  assert.notDeepEqual(r.frontier[3].groups,r.frontier[4].groups)
})
test('strict integer parsing and duplicate key rejection',()=>{
  const s=JSON.stringify(small)
  for(const bad of ['2.00000000000000001','2e0','2,"units":2'])
    assert.throws(()=>parse(s.replace(':2,',':'+bad+',')))
  assert.throws(()=>parse(s.replace('0,0','-0,0')))
  assert.throws(()=>parse(s.replace('units','un\\u0069ts')))
  assert.deepEqual(parse(JSON.stringify(small,null,2)),small)
})
test('reject impossible bounds, bad stores and unsafe numbers',()=>{
  for(const j of [{batch:0},{batch:3},{units:49},{units:1.1},{cap:3},{cap:0},{low:[0,3]},
    {low:[1,2]},{high:[1,0]},{low:[0]},{high:[-1,1]},{stores:[[1,1,1]]},
    {stores:[[1,1,1],[1,0]]},{stores:[[101,0,1],[1,1,1]]},{stores:Array(15).fill([2,0,0])},
    {stores:[[1,0,10001],[1,0,0]]},{high:Array(2)},{low:[false,0]},{limit:NaN}])
    assert.throws(()=>validate({...small,...j}))
})
test('CLI rejects corruption and bad requests',()=>{
  const run=(...args)=>spawnSync(process.execPath,['cli.mjs',...args],{cwd:new URL('.',import.meta.url),encoding:'utf8'})
  const bad=run('verify','examples/launch.json','evidence/damaged.json')
  assert.equal(bad.status,1)
  assert.match(bad.stderr,/Report mismatch/)
  for(const args of [['csv','examples/launch.json','1','3'],['demo','bad'],['plan','missing'],['verify']])
    assert.equal(run(...args).status,1)
})
