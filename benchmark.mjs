// Paired synthetic test of allocation quality, with independent scoring of all witnesses.
import assert from 'node:assert/strict'
import {performance} from 'node:perf_hooks'
import {solve} from './core.mjs'

const seed=0x53495a45
let state=seed
function draw(lo,hi){
  state^=state<<13
  state^=state>>>17
  state^=state<<5
  return lo+Math.floor((state>>>0)/2**32*(hi-lo+1))
}
const list=(n,f)=>Array.from({length:n},(_,i)=>f(i))
const sum=a=>a.reduce((v,x)=>v+x,0)
function generate(clustered,n=draw(5,9),s=draw(3,6),units=draw(8,18),cap=draw(2,5)){
  const low=list(s,()=>draw(0,1))
  const high=list(s,()=>draw(Math.ceil(units/s),units))
  const shapes=list(3,()=>list(s,()=>draw(1,25)))
  const stores=list(n,()=>{
    const c=draw(1,12)
    const shape=clustered?shapes[draw(0,2)].map(x=>x+draw(0,4)):list(s,()=>draw(1,25))
    const total=sum(shape)
    const target=draw(80,120)*units*c
    return [c,...shape.map(x=>Math.round(target*x/(100*total)))]
  })
  return {units,batch:1,cap,low,high,stores}
}

// Each method has its own cache. A group recipe is obtained by repeatedly
// filling the slot that serves the largest remaining marginal demand.
function heuristic(j,mode){
  const {low,high,stores}=j
  const n=stores.length,s=low.length,full=(1<<n)-1
  const cache=[]
  function group(mask){
    if(cache[mask])return cache[mask]
    const indices=[]
    for(let i=0;i<n;i++)if(mask&(1<<i))indices.push(i)
    const cartons=sum(indices.map(i=>stores[i][0]))
    const recipe=low.slice()
    let missing=0
    for(const i of indices)for(let a=0;a<s;a++)
      missing+=Math.max(0,stores[i][a+1]-stores[i][0]*recipe[a])
    for(let slots=j.units-sum(low);slots>0;slots--){
      let best=-1,key
      for(let a=0;a<s;a++){
        if(recipe[a]===high[a])continue
        let gain=0
        for(const i of indices){
          const c=stores[i][0]
          gain+=Math.max(0,Math.min(c,stores[i][a+1]-c*recipe[a]))
        }
        if(gain>best){best=gain;key=a}
      }
      recipe[key]++
      missing-=best
    }
    return cache[mask]={stores:indices,recipe,cartons,missing,id:recipe.join(',')}
  }
  function split(masks){
    let gain=-1,chosen=masks
    for(const [k,m] of masks.entries()){
      for(let x=(m-1)&m;x;x=(x-1)&m){
        const y=m^x
        if(x<y)break // symmetric split
        const a=group(x),b=group(y)
        if(Math.min(a.cartons,b.cartons)<j.batch)continue
        const v=group(m).missing-a.missing-b.missing
        if(v>gain){
          chosen=masks.slice()
          chosen.splice(k,1,x,y)
          gain=v
        }
      }
    }
    return chosen
  }
  function refine(masks){
    // Best strictly improving single-store transfer or exchange. Keep all
    // groups nonempty and recompute the two recipes after every trial move.
    for(;;){
      let gain=0,chosen=masks
      for(let a=0;a<masks.length;a++)for(let b=a+1;b<masks.length;b++){
        const x=masks[a],y=masks[b]
        const cost=group(x).missing+group(y).missing
        for(const i of [...group(x).stores,-1])for(const k of [...group(y).stores,-1]){
          const diff=(i<0?0:1<<i)|(k<0?0:1<<k)
          if(!diff||!(x^diff)||!(y^diff))continue
          const p=group(x^diff),q=group(y^diff)
          if(Math.min(p.cartons,q.cartons)<j.batch)continue
          const v=cost-p.missing-q.missing
          if(v>gain){
            chosen=masks.slice()
            chosen[a]^=diff
            chosen[b]^=diff
            gain=v
          }
        }
      }
      if(!gain)return masks
      masks=chosen
    }
  }
  function pack(masks){
    const packed=new Map()
    for(const m of masks){
      const g=group(m)
      if(!packed.has(g.id))packed.set(g.id,{stores:[],recipe:g.recipe})
      packed.get(g.id).stores.push(...g.stores)
    }
    const groups=[...packed.values()]
    return {groups,missing:sum(masks.map(m=>group(m).missing)),used:groups.length}
  }
  let masks=[full]
  let best=pack(masks)
  return list(j.cap,k=>{
    if(k&&mode!=='pooled')masks=split(masks)
    const r=pack(mode==='local'?refine(masks):masks)
    if(r.missing<best.missing||(r.missing===best.missing&&r.used<best.used))best=r
    return best
  })
}

function check(j,row,cap){
  const assigned=new Set(),recipes=new Set()
  let missing=0
  for(const {stores,recipe} of row.groups){
    assert.equal(recipe.length,j.low.length)
    assert.equal(sum(recipe),j.units)
    assert(recipe.every((x,a)=>Number.isInteger(x)&&j.low[a]<=x&&x<=j.high[a]))
    recipes.add(recipe.join(','))
    let cartons=0
    for(const i of stores){
      assert(Number.isInteger(i)&&i>=0&&i<j.stores.length&&!assigned.has(i))
      assigned.add(i)
      const [c,...d]=j.stores[i]
      cartons+=c
      missing+=sum(d.map((v,a)=>Math.max(0,v-c*recipe[a])))
    }
    assert(cartons>=j.batch)
  }
  assert.equal(assigned.size,j.stores.length)
  assert.equal(recipes.size,row.groups.length)
  assert.equal(recipes.size,row.used)
  assert(row.used<=cap)
  assert.equal(missing,row.missing)
}

const methods=['pooled','divisive','local','full']
const costs=Object.fromEntries(methods.map(m=>[m,[]]))
function permutations(a){
  return a.length?a.flatMap(x=>permutations(a.filter(y=>y!==x)).map(p=>[x,...p])):[[]]
}
const trials=[]
for(let round=0;round<6;round++)for(const order of permutations(methods)){
  for(const clustered of [false,true]){
    const j=generate(clustered)
    const batch=Math.ceil(sum(j.stores.map(a=>a[0]))*draw(16,32)/100)
    for(const tight of [false,true]){
      trials.push({order,job:{...j,batch:tight?batch:1},
        key:(clustered?'clustered':'diffuse')+(tight?'Tight':'Loose')})
    }
  }
}
function run({order,job,key},warm=false){
  const results={}
  for(const m of order){
    const start=performance.now()
    const rows=m==='full'?solve(job).frontier:heuristic(job,m)
    const elapsed=performance.now()-start
    if(!warm)costs[m].push(elapsed)
    assert.equal(rows.length,job.cap)
    rows.forEach((r,i)=>check(job,r,i+1))
    results[m]=rows
  }
  for(let i=0;i<job.cap;i++){
    const [p,d,l,f]=methods.map(x=>results[x][i].missing)
    assert(p>=d&&d>=l&&l>=f)
    if(i<2)assert.equal(d,f)
  }
  const row={key,job}
  for(const m of methods){
    const {missing,used,groups}=results[m].at(-1)
    row[m]={missing,used,groups}
  }
  return row
}
trials.slice(0,24).forEach(t=>run(t,true))
const rows=trials.map(t=>run(t))
function summary(items){
  const total=m=>sum(items.map(r=>r[m].missing))
  const result={jobs:items.length,fullMissing:total('full')}
  for(const name of methods.slice(0,-1)){
    const gaps=items.map(r=>r[name].missing-r.full.missing)
    result[name]={
      totalMissing:total(name),excess:sum(gaps),maxExcess:Math.max(...gaps),
      equalMissing:gaps.filter(x=>x===0).length,
      equalBoth:items.filter((r,i)=>gaps[i]===0&&r[name].used===r.full.used).length
    }
  }
  return result
}
const overall=summary(rows)
const strata=Object.fromEntries([...new Set(rows.map(r=>r.key))]
  .map(key=>[key,summary(rows.filter(r=>r.key===key))]))
const byCap=Object.fromEntries([2,3,4,5].map(k=>[k,summary(rows.filter(r=>r.job.cap===k))]))
const examples={
  allTie:rows.find(r=>r.pooled.missing===r.full.missing),
  localGain:rows.find(r=>r.local.missing<r.divisive.missing),
  localMiss:rows.find(r=>r.local.missing>r.full.missing),
  sameCountMiss:rows.find(r=>r.local.missing>r.full.missing&&r.local.used===r.full.used),
  largestLocalMiss:rows.reduce((a,b)=>b.local.missing-b.full.missing>a.local.missing-a.full.missing?b:a)
}
for(const r of Object.values(examples))assert(r)
const ms={}
for(const m of methods){
  const samples=costs[m].sort((a,b)=>a-b)
  const at=q=>+samples[Math.ceil(samples.length*q)-1].toFixed(6)
  ms[m]={p50:at(.5),p95:at(.95),max:at(1)}
}

// Every pair of forbidden triples intersects in one size. Two classes share
// at most 3 active sizes, so no shared recipe can use all 48 slots profitably.
const absent=[[0,1,2],[0,3,4],[0,5,6],[1,3,5],[1,4,6],[2,3,6]]
const ties={units:48,batch:2,cap:6,low:Array(8).fill(0),high:Array(8).fill(48),
  stores:list(14,i=>[1,...list(8,a=>absent[i%6].includes(a)?0:15)])}
const stress=[]
for(const [key,job] of [['diffuse',generate(false,14,8,48,6)],['ties',ties]]){
  const start=performance.now()
  const {frontier}=solve(job)
  ms[key]=+(performance.now()-start).toFixed(6)
  frontier.forEach((r,i)=>check(job,r,i+1))
  const {missing,used,count,together}=frontier.at(-1)
  if(key==='ties'){
    assert.equal(missing,378)
    assert.equal(used,6)
    // Each class chooses five deficits from 15 summing to 27.
    // C(31,4) - 5*C(15,4) = 24640 possibilities independently.
    assert.equal(count,String(24640n**6n))
    for(let i=0;i<14;i++)for(let k=0;k<14;k++)
      assert.equal(together[i][k],i%6===k%6?count:'0')
  }
  stress.push({key,job,missing,used,count})
}
const rssKiB=process.resourceUsage().maxRSS
console.log(JSON.stringify({
  seed,design:'Xorshift32 synthetic paired jobs. Two demand shapes, each with the same stores tested at batch 1 and ceil(16–32% of cartons). One JS thread, no timeout. Each method returns all caps, fresh cache, 24 warmups, all 24 method orders six times per stratum. Timings exclude witness checks. Only full counts optima.',
  measures:'Final cap only for quality. Excess is additional missing units vs full. Equal both means equal missing units and equal number of distinct recipes. Examples include the first matching case and the maximum local gap.',
  overall,strata,byCap,examples,stress,ms,rssKiB
},null,2))
if(ms.diffuse>=3000||ms.ties>=3000||rssKiB>=384*1024)process.exitCode=1
