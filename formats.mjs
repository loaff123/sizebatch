import {planAt,validate} from './core.mjs'
export function parse(raw){
  const input=validate(JSON.parse(raw))
  if(raw.replace(/[ \t\n\r]+/g,'')!==JSON.stringify(input))
    throw Error('Use unique plain keys and decimal integers without negative zero or exponents')
  return input
}
export function allocations(job,groups){
  const rows=Array(job.stores.length)
  for(const [idx,{stores,recipe}] of groups.entries())for(const i of stores){
    const [cartons,...demand]=job.stores[i]
    const stock=recipe.map(q=>q*cartons)
    const difference=stock.map((q,j)=>q-demand[j])
    const missing=difference.reduce((a,x)=>a+Math.max(0,-x),0)
    const excess=difference.reduce((a,x)=>a+Math.max(0,x),0)
    rows[i]={cartons,demand,stock,difference,missing,excess,group:String.fromCharCode(65+idx)}
  }
  return rows
}
export function csv(report,cap=report.job.cap,rank='1'){
  const {job}=report
  const groups=planAt(job,cap,rank)
  const rows=allocations(job,groups)
  const result=['cap,plan,store,pack,cartons,size,per_carton,forecast,shipped,short,excess']
  rows.forEach(({group,cartons,stock,demand,difference},i)=>{
    stock.forEach((q,j)=>result.push([cap,'P'+rank,i+1,group,cartons,j+1,q/cartons,demand[j],q,Math.max(-difference[j],0),Math.max(difference[j],0)].join(',')))
  })
  return result.join('\r\n')+'\r\n'
}
