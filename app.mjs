import {solve,planAt,validate} from './core.mjs'
import {parse,csv,allocations} from './formats.mjs'

const $=id=>document.getElementById(id)
const presets={}
let report,cap,rank,zh=false,active=0
const t=(en,cn)=>zh?cn:en
const sum=arr=>arr.reduce((a,b)=>a+b,0)
function coverage(demand,missing){
  if(!demand)return '—'
  const p=((demand-missing)*100/demand).toFixed(1)
  if(missing&&p==='100.0')return '＜100%'
  if(missing<demand&&p==='0.0')return '＞0%'
  return p+'%'
}
const tier=()=>report.frontier[cap-1]
const short=x=>x.length>8?x.slice(0,4)+'…'+x.slice(-3):x
const name=i=>t('Store ','门店 ')+(i+1)
const code=i=>String.fromCharCode(65+i)
const sizes=job=>job.low.length===5?['XS','S','M','L','XL']:job.low.length===3?['S','M','L']:job.low.map((_,i)=>'#'+(i+1))
const dyes=['#f8b784','#e47960','#882e46','#307876','#303553','#b091c4','#a3b778','#a67249']
function shirt(i){
  return '<svg viewBox="0 0 64 60" aria-hidden="true"><path fill="'+dyes[i]+'" d="M22 3Q32 14 42 3L51 6L63 19L53 29L48 24V56Q32 59 16 56V24L11 29L1 19L13 6Z"/>'+
    '<path fill="none" stroke="#35273c" stroke-opacity=".4" stroke-width="1.5" d="M13 6L16 24M51 6L48 24M20 4Q32 19 44 4M16 52Q32 55 48 52M4 16L14 26M60 16L50 26"/>'+
    '<path fill="#fff" fill-opacity=".15" d="M16 24L22 32V56H16Z"/></svg>'
}
function renderPairs(){
  const {count,together}=tier()
  $('links').innerHTML=together[active].map((v,i)=>{
    if(i===active)return ''
    const fixed=v===count,none=v==='0'
    return '<div class="'+(fixed?'always':none?'never':'sometimes')+'">'+name(i)+'<b>'+
      (fixed?t('Always','总是'):none?t('Never','从不'):t('Varies','可变'))+
      '</b>'+v+' / '+count+'</div>'
  }).join('')
}
function draw(){
  const {job,frontier}=report
  const {used,count,missing,groups}=tier()
  const current=rank==='1'?groups:planAt(job,cap,rank)
  const rows=allocations(job,current)
  const labels=sizes(job)
  const base=frontier[0].missing
  const demand=sum(rows.map(r=>sum(r.demand)))
  const surplus=sum(rows.map(r=>r.excess))
  $('stats').innerHTML=[[t('Units short','缺货件数'),missing],[t('Extra units','多余件数'),surplus],[t('Mixes used','配码种数'),used],[t('Demand met','需求满足率'),coverage(demand,missing)]].map(([a,b])=>'<div><small>'+a+'</small><b>'+b+'</b></div>').join('')
  for(const btn of $('caps').children)btn.setAttribute('aria-pressed',String(+btn.value===cap))
  const change=cap===1?0:frontier[cap-2].missing-missing
  $('delta').textContent=cap===1?t('Single mix baseline. Every store receives the same size ratio.','单一配码基线。各店按相同尺码比例收货。'):
    t('Compared with one mix, ','与单一配码相比，少缺 ')+(base-missing)+t(' fewer units short. Raising the limit by one saves ',' 件。本档少缺 ')+change+t(change===1?' unit.':' units.',' 件。')+
    (used<cap?t(' A smaller set is enough.',' 用更少配码就能达到相同结果。'):'')
  $('jump').textContent=t('Plan ','方案 ')+short(rank)+' / '+short(count)
  $('jump').setAttribute('aria-label',t('Choose plan ','选择方案 ')+rank+' / '+count)
  $('back').disabled=rank==='1'
  $('next').disabled=rank===count
  $('packs').innerHTML=current.map(({stores,recipe},i)=>
    '<div class="pack"><div><h3>'+t('Mix ','配码 ')+code(i)+' · '+sum(stores.map(j=>job.stores[j][0]))+t(sum(stores.map(j=>job.stores[j][0]))===1?' carton':' cartons',' 箱')+'</h3><small>'+
    t('Stores ','门店 ')+stores.map(j=>j+1).join(', ')+'</small></div><div class="sizes">'+recipe.map((q,j)=>'<div class="size">'+shirt(j)+'<span>'+labels[j]+'</span> '+q+'</div>').join('')+'</div></div>').join('')
  $('planHint').textContent=t('Quantities per carton. ','每箱各尺码件数。')+
    (count==='1'?t('This allocation is unique.','此分配唯一。'):
    t('Select the plan number to jump to any tie. Mix letters are local to this plan.','点方案编号可跳转至任意并列方案。配码字母仅在当前方案内有效。'))
  $('table').innerHTML='<thead><tr>'+[t('Store','门店'),t('Mix','配码'),t('Cartons','箱数'),...labels,t('Short','缺货'),t('Extra','多余')].map(h=>'<th scope="col">'+h+'</th>').join('')+
    '</tr></thead><tbody>'+rows.map((r,i)=>'<tr><th scope="row">'+(i+1)+'</th><td>'+r.group+'</td><td>'+r.cartons+'</td>'+
      r.difference.map((v,j)=>'<td class="'+(v<0?'neg':v>0?'pos':'')+'">'+r.stock[j]+' / '+r.demand[j]+'</td>').join('')+
      '<td>'+r.missing+'</td><td>'+r.excess+'</td></tr>').join('')+'</tbody>'
  renderPairs()
}
function render(){
  document.documentElement.lang=zh?'zh-Hans':'en'
  $('lang').lang=zh?'en':'zh-Hans'
  const words={
    help:['Guide','指南'],lang:['简体中文','English'],category:['Merchandising  /  Apparel','商品企划  /  服装'],
    title:['Size mix planner','服装配码规划'],edit:['Edit order','编辑订单'],
    capTitle:['Mix limit','配码种类上限'],capHint:['Select a limit. Each value shows the lowest shortage in units.','选择一个上限。各档数字表示最低缺货件数。'],
    mix:['Carton contents','装箱明细'],pairTitle:['Which stores stay together?','哪些店始终共用配码？'],
    pairHint:['Select a store to see how often it shares a size mix with each other store across all optimal plans at this limit.','选择一家店，查看当前上限的所有最优方案中，其他店与它共用配码的次数。'],
    storeLabel:['Compare with','对照门店'],pairNote:['Each fraction counts plans. It does not predict the chance of a sale.','分数表示共用配码的方案数占比，不能预测销售概率。'],
    shipTitle:['Store allocation','门店分货'],shipHint:['Shipped / forecast by size. Orange marks a shortage, teal an excess.','各尺码发货量 / 预测量。橙色表示缺货，青色表示多余。'],
    file:['Order JSON','订单 JSON'],json:['Report JSON','报告 JSON'],csv:['Dispatch CSV','配货 CSV'],
    saveHint:['CSV exports this plan. The report records every limit with plan 1 and exact pairing counts.','CSV 导出当前方案。报告包含各档的第一个方案和精确配对计数。'],
    footer:['One product · Fixed cartons per store · Runs in this browser without uploads','单款商品 · 每店箱数固定 · 浏览器内计算，不上传数据'],
    guideTitle:['Plan a size run','配码指南'],close:['Close','关闭'],pickTitle:['Choose an optimal plan','选择并列最优方案'],rankLabel:['Plan number','方案编号'],go:['Show plan','显示方案'],exit:['Cancel','取消'],
    editTitle:['Order constraints','订单约束'],editHint:['Enter integers with commas between sizes. All stores use the same size order, from smallest to largest.','请用整数，尺码之间用英文逗号分隔。所有门店统一从小码到大码。'],
    loadText:['Import order JSON (≤ 1 MiB)','导入订单 JSON（≤ 1 MiB）'],
    unitsText:['Units per carton (1–48)','每箱件数 (1–48)'],batchText:['Min cartons per mix','每种最少箱数'],capText:['Mix limit (1–6)','配码上限 (1–6)'],
    lowText:['Minimum per size in a carton (2–8 sizes)','每箱各码最少件数（2–8 码）'],highText:['Maximum per size in a carton','每箱各码最多件数'],
    storesText:['2–14 stores, one per line. Cartons (1–100), then forecast units per size (0–10000)','2–14 店，每行先写箱数（1–100），再写各码预测件数（0–10000）'],
    cancel:['Cancel','取消'],apply:['Calculate','计算']
  }
  for(const [k,v] of Object.entries(words))$(k).textContent=t(...v)
  document.title='SizeBatch · '+$('title').textContent
  $('sample').setAttribute('aria-label',t('Order','订单'))
  $('back').setAttribute('aria-label',t('Previous plan','上一个方案'))
  $('next').setAttribute('aria-label',t('Next plan','下一个方案'))
  const key=$('sample').value
  for(const o of $('sample').options){
    o.textContent=({launch:t('Jersey launch','新款上架'),basics:t('Basics','基础款'),custom:t('Custom','自定义')})[o.value]
    o.hidden=o.value==='custom'&&key!=='custom'
  }
  $('notes').innerHTML=[
    t('Each store has a fixed carton commitment. A mix specifies how many units of each size go into one carton. All cartons for one store must use the same mix. The minimum batch applies to all stores using that mix together.','各店收货箱数已定。配码规定一箱里各尺码的件数。一家店只能用一种配码，使用同一配码的门店合计箱数须达到最低批量。'),
    t('For each limit, minimize missing units across stores and sizes, then use the fewest distinct mixes. Extra units in one size cannot fill a gap in another. No prices, transfers or demand uncertainty are modeled.','每档先最小化所有门店各码的缺货总件数，再最小化配码种数。不同尺码的余缺不能抵消。未考虑价格、调拨和需求不确定性。'),
    t('In Jersey launch, compare limits 3 and 4. At 3, switch plans and follow store 7. Its mix changes without changing total shortage. Pair counts include every tied allocation of actual size vectors.','在新款上架中比较第 3 和第 4 档。第 3 档可切换方案，观察 7 号店如何换组而不改变缺货总数。配对统计按各店实际配码向量计算全部并列方案。'),
    t('Examples are synthetic. Sizes are positional. With three columns the labels are S–L, with five XS–XL, otherwise numbered. Export before reloading.','示例均为合成数据。尺码按列区分，三码标 S–L，五码标 XS–XL，其他按顺序编号。刷新前请导出。')
  ].map(x=>'<p>'+x+'</p>').join('')
  if(!report){
    $('error').textContent=t('Examples unavailable. Reload over HTTP.','示例不可用，请通过 HTTP 重新加载。')
    return
  }
  const {job,frontier}=report
  $('info').textContent=(key==='custom'?t('Custom','自定义'):t('Synthetic','模拟订单'))+' · '+job.stores.length+t(' stores',' 家店')+' · '+job.units+t(job.units===1?' unit per carton':' units per carton',' 件/箱')+' · '+job.batch+t(job.batch===1?' carton minimum per mix':' cartons minimum per mix',' 箱起订/种')
  $('caps').innerHTML=frontier.map(r=>'<button class="cap" value="'+r.cap+'"><span>'+r.cap+t(r.cap===1?' mix':' mixes',' 种')+'</span><svg aria-hidden="true"><rect width="100%" height="10" rx="4" fill="#fff" opacity=".2"/><rect width="'+(100*r.missing/Math.max(1,frontier[0].missing))+'%" height="10" rx="4" fill="currentColor"/></svg><b>'+r.missing+'</b></button>').join('')
  $('store').innerHTML=job.stores.map((_,i)=>'<option value="'+i+'">'+name(i)+'</option>').join('')
  $('store').value=active
  draw()
  $('board').hidden=false
}
function load(job){
  report=solve(job)
  cap=Math.min(3,job.cap)
  rank='1'
  active=$('sample').value==='launch'?6:0
  render()
}
$('caps').onclick=ev=>{
  const btn=ev.target.closest('button')
  if(btn){cap=Number(btn.value);rank='1';draw()}
}
$('store').onchange=()=>{active=Number($('store').value);renderPairs()}
$('back').onclick=()=>{rank=String(BigInt(rank)-1n);draw()}
$('next').onclick=()=>{rank=String(BigInt(rank)+1n);draw()}
$('jump').onclick=()=>{
  $('range').textContent='1 – '+tier().count
  $('rank').value=rank
  $('rankError').textContent=''
  $('picker').showModal()
  $('rank').select()
}
$('exit').onclick=()=>$('picker').close()
$('seek').onsubmit=ev=>{
  ev.preventDefault()
  const n=$('rank').value.trim()
  if(!/^[1-9][0-9]{0,79}$/.test(n)||BigInt(n)>BigInt(tier().count)){
    $('rankError').textContent=t('Enter a plan number in range.','请输入范围内的方案编号。')
    return
  }
  rank=n
  draw()
  $('picker').close()
}
$('lang').onclick=()=>{zh=!zh;render()}
$('help').onclick=()=>$('guide').showModal()
$('close').onclick=()=>$('guide').close()
$('sample').onchange=()=>load(presets[$('sample').value]??report.job)
function fill(j){
  for(const key of ['units','batch','cap','low','high','stores'])
    $(key).value=key==='stores'?j.stores.join('\n'):j[key]
  $('invalid').textContent=''
}
$('edit').onclick=()=>{
  fill(report.job)
  $('load').value=''
  $('editor').showModal()
}
$('cancel').onclick=()=>$('editor').close()
$('load').onchange=async()=>{
  const file=$('load').files[0]
  if(!file)return
  $('apply').disabled=true
  try{
    if(file.size>1048576)throw Error()
    const j=parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer()))
    if(file===$('load').files[0])fill(j)
  }catch{
    $('invalid').textContent=t('Invalid input. Import an order JSON. Fields unchanged.','订单文件无效。表单未更改。')
  }finally{$('apply').disabled=false}
}
$('form').onsubmit=ev=>{
  ev.preventDefault()
  const num=x=>{
    if(!/^[0-9]+$/.test(x.trim()))throw Error()
    return Number(x)
  }
  const nums=x=>x.split(',').map(num)
  let job
  try{
    job={units:num($('units').value),batch:num($('batch').value),cap:num($('cap').value),
      low:nums($('low').value),high:nums($('high').value),stores:$('stores').value.trim().split('\n').map(nums)}
    validate(job)
  }catch(e){
    $('invalid').textContent=({
      units:t('Enter 1–48 units per carton.','每箱 1–48 件。'),
      batch:t('Minimum batch must be positive and within the carton total.','最低批量须为正且不超过总箱数。'),
      cap:t('Use 1–6 mixes, up to the number of stores.','配码 1–6 种，且不得超过门店数。'),
      bounds:t('Check 2–8 pairs of size bounds. Each must fit the carton and the totals must allow the carton to be filled.','检查 2–8 对上下限。各码不能超过每箱件数，且总量须能装满一箱。'),
      stores:t('Check store count, cartons and one forecast per size.','请检查门店数、箱数和各码预测。')
    })[e.message]??t('Use integers and commas only.','请用整数和英文逗号。')
    return
  }
  $('sample').value='custom'
  load(job)
  $('editor').close()
}
for(const id of ['file','json','csv'])$(id).onclick=()=>{
  const data=id==='csv'?csv(report,cap,rank):JSON.stringify(id==='file'?report.job:report)+'\n'
  const link=document.createElement('a')
  link.download=({file:'order.json',json:'plan.json',csv:'dispatch-'+cap+'-'+rank+'.csv'})[id]
  link.href=URL.createObjectURL(new Blob([data],{type:id==='csv'?'text/csv':'application/json'}))
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),30000)
}
try{
  for(const key of ['launch','basics']){
    const res=await fetch('./examples/'+key+'.json')
    if(!res.ok)throw Error()
    presets[key]=parse(await res.text())
  }
  load(presets.launch)
  $('edit').disabled=$('sample').disabled=false
}catch{render()}
