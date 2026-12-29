// All store indices in the API are zero-based. Each mask represents a set of stores.
const sum=a=>a.reduce((s,x)=>s+x,0)
const integer=(x,a,b)=>Number.isSafeInteger(x)&&x>=a&&x<=b
const list=(a,n,m=n)=>Array.isArray(a)&&integer(a.length,n,m)

export function validate(job){
  if(!job||Object.keys(job).sort().join('|')!=='batch|cap|high|low|stores|units')throw Error('fields')
  const {units,batch,cap,low,high,stores}=job
  if(!integer(units,1,48))throw Error('units')
  if(!list(low,2,8)||!list(high,low.length))throw Error('bounds')
  for(let i=0;i<low.length;i++)
    if(!integer(low[i],0,units)||!integer(high[i],low[i],units))throw Error('bounds')
  if(sum(low)>units||sum(high)<units)throw Error('bounds')
  if(!list(stores,2,14))throw Error('stores')
  for(const r of stores){
    if(!list(r,low.length+1)||!integer(r[0],1,100)||![...r].slice(1).every(x=>integer(x,0,10000)))
      throw Error('stores')
  }
  if(!integer(cap,1,Math.min(6,stores.length)))throw Error('cap')
  if(!integer(batch,1,sum(stores.map(r=>r[0]))))throw Error('batch')
  return job
}

// For tied marginal slots, each size must take a prefix. Count bounded
// compositions of the remaining slots, without labelling identical units.
function combinations(widths,n){
  const a=Array(n+1).fill(0)
  a[0]=1
  for(const w of widths){
    if(w===0)continue
    for(let i=1;i<=n;i++)a[i]+=a[i-1]
    for(let i=n;i>w;i--)a[i]-=a[i-w-1]
  }
  return BigInt(a[n])
}

function prepare({units,low,high,stores}){
  const size=low.length,states=1<<stores.length,stride=size*units
  const gain=new Uint16Array(states*stride)
  const cartons=new Uint16Array(states)
  const start=new Int32Array(states)
  const cost=new Int32Array(states)
  const packs=Array(states),counts=Array(states)
  const free=units-sum(low)
  const cut=new Uint16Array(states)
  for(const [i,[m,...d]] of stores.entries()){
    const bit=1<<i
    cartons[bit]=m
    for(let j=0;j<size;j++){
      start[bit]+=Math.max(0,d[j]-m*low[j])
      for(let k=low[j];k<high[j];k++)
        gain[bit*stride+j*units+k]=Math.max(0,Math.min(m,d[j]-m*k))
    }
  }
  for(let mask=1;mask<states;mask++){
    const bit=mask&-mask,rest=mask^bit,base=mask*stride
    if(rest){
      cartons[mask]=cartons[rest]+cartons[bit]
      start[mask]=start[rest]+start[bit]
      for(let j=0;j<stride;j++)gain[base+j]=gain[rest*stride+j]+gain[bit*stride+j]
    }
    const pack=low.slice()
    cost[mask]=start[mask]
    for(let k=0;k<free;k++){
      let best=-1,index
      for(let j=0;j<size;j++){
        if(pack[j]===high[j])continue
        const v=gain[base+j*units+pack[j]]
        if(v>best){best=v;index=j}
      }
      pack[index]++
      cost[mask]-=best
      cut[mask]=best
    }
    packs[mask]=pack
  }
  function ties(mask){
    const widths=Array(size).fill(0)
    let need=free
    for(let j=0;j<size;j++)for(let k=low[j];k<high[j];k++){
      const v=gain[mask*stride+j*units+k]
      if(v>cut[mask])need--
      if(v===cut[mask])widths[j]++
    }
    return {widths,need}
  }
  function variants(mask){
    if(!free)return 1n
    if(counts[mask])return counts[mask]
    const {widths,need}=ties(mask)
    return counts[mask]=combinations(widths,need)
  }
  function variant(mask,index){
    if(!index)return packs[mask].slice()
    let {widths,need}=ties(mask)
    const result=low.slice()
    for(let j=0;j<size;j++){
      for(let k=low[j];k<high[j];k++)
        if(gain[mask*stride+j*units+k]>cut[mask])result[j]++
      for(let m=Math.min(widths[j],need);m>=0;m--){
        const ways=combinations(widths.slice(j+1),need-m)
        if(index<ways){result[j]+=m;need-=m;break}
        index-=ways
      }
    }
    if(need||index)throw Error('recipe rank')
    return result
  }
  return {cartons,cost,variant,variants}
}

function engine(input){
  const {units,batch,cap,low,high,stores}=validate(input)
  const job=structuredClone({units,batch,cap,low,high,stores})
  const n=stores.length,total=(1<<n)-1
  const {cartons,cost,variant,variants}=prepare(job)
  const memo=Array.from({length:cap+1},()=>Array(total+1))
  const empty={value:0,ways:1n,choices:[]}
  const impossible={value:Infinity,ways:0n}
  const members=mask=>Array.from({length:n},(_,i)=>i).filter(i=>mask&(1<<i))
  // Use exactly k groups. Include the first remaining store in the next
  // group to visit each unordered partition once.
  function dp(mask,k){
    if(!mask)return k?impossible:empty
    if(!k||cartons[mask]<k*batch)return impossible
    if(memo[k][mask])return memo[k][mask]
    if(k===1)return memo[k][mask]={value:cost[mask],ways:variants(mask),choices:[mask]}
    let value=Infinity
    const first=mask&-mask,tail=mask^first,choices=[]
    for(let rest=tail;rest;rest=(rest-1)&tail){
      const group=mask^rest
      if(cartons[group]<batch||cost[group]>value)continue
      const score=cost[group]+dp(rest,k-1).value
      if(score===Infinity||score>value)continue
      if(score<value){choices.length=0;value=score}
      choices.push(group)
    }
    if(!choices.length)return memo[k][mask]=impossible
    let ways=0n
    for(const g of choices)ways+=variants(g)*dp(mask^g,k-1).ways
    return memo[k][mask]={value,ways,choices}
  }

  // Emit only strict improvements. On these tiers optimal groups cannot
  // share a recipe, since merging them would attain the same cost earlier.
  function unpack(used,index){
    const groups=[]
    let mask=total
    for(let k=used;k;k--){
      for(const g of dp(mask,k).choices){
        const suffix=dp(mask^g,k-1).ways
        const block=variants(g)*suffix
        if(index>=block){index-=block;continue}
        groups.push({stores:members(g),recipe:variant(g,index/suffix)})
        index%=suffix
        mask^=g
        break
      }
    }
    if(mask||index)throw Error('plan rank')
    return groups
  }
  function describe(used,root){
    const groups=unpack(used,0n)
    // Forward prefix counts × exact suffix counts, accumulated by group.
    let level=new Map([[total,1n]])
    const mass=new Map()
    for(let k=used;k;k--){
      const next=new Map()
      for(const [state,weight] of level)for(const g of dp(state,k).choices){
        const rest=state^g,prefix=weight*variants(g)
        next.set(rest,(next.get(rest)??0n)+prefix)
        mass.set(g,(mass.get(g)??0n)+prefix*dp(rest,k-1).ways)
      }
      level=next
    }
    if(level.get(0)!==root.ways)throw Error('plan count')
    const pairs=Array.from({length:n},()=>Array(n).fill(0n))
    for(const [g,w] of mass){
      const ids=members(g)
      for(const i of ids)for(const j of ids)pairs[i][j]+=w
    }
    return {missing:root.value,used,count:String(root.ways),together:pairs.map(r=>r.map(String)),groups}
  }
  // No grouping can outperform giving every store its own unconstrained mix.
  const floor=sum(stores.map((_,i)=>cost[1<<i]))
  return {job,describe,unpack,floor,root:k=>dp(total,k)}
}

export function solve(input){
  const {job,describe,root,floor}=engine(input)
  const frontier=[]
  let best
  for(let k=1;k<=job.cap;k++){
    if(best?.missing!==floor){
      const entry=root(k)
      if(!best||entry.value<best.missing)best=describe(k,entry)
    }
    frontier.push({cap:k,...structuredClone(best)})
  }
  return {job,frontier}
}

// Retrieve a single plan without visiting any of its predecessors.
export function planAt(input,cap,rank){
  if(typeof rank!=='string'||!/^[1-9][0-9]{0,79}$/.test(rank))throw Error('rank')
  const {job,root,unpack,floor}=engine(input)
  if(!integer(cap,1,job.cap))throw Error('cap')
  let used=1
  for(let k=2;k<=cap&&root(used).value>floor;k++)if(root(k).value<root(used).value)used=k
  if(BigInt(rank)>root(used).ways)throw Error('rank')
  return unpack(used,BigInt(rank)-1n)
}
