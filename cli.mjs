import {statSync,readFileSync} from 'node:fs'
import {solve} from './core.mjs'
import {parse,csv} from './formats.mjs'

function read(file){
  const s=statSync(file)
  if(!s.isFile()||s.size>1048576)throw Error('Expected a regular file of at most 1 MiB')
  return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(readFileSync(file))
}
function main([op,file,other,rank,...rest]){
  const usage='Usage: node cli.mjs demo | plan FILE | verify FILE REPORT | csv FILE [CAP [RANK]]'
  if(rest.length)throw Error(usage)
  if(op==='demo'&&file===undefined){
    for(const name of ['launch','basics']){
      const r=solve(parse(read(new URL('./examples/'+name+'.json',import.meta.url))))
      console.log(name)
      for(const x of r.frontier)
        console.log('cap',x.cap,'used',x.used,'short',x.missing,'plans',x.count)
      const x=r.frontier[Math.min(2,r.job.cap-1)]
      console.log('Cap',x.cap,'plan 1')
      for(const g of x.groups)console.log('Stores',g.stores.map(i=>i+1).join(','),'pack',g.recipe.join('/'))
    }
    return
  }
  if(!file||!['plan','verify','csv'].includes(op)||(rank!==undefined&&op!=='csv')||
    (op==='plan'&&other!==undefined)||(op==='verify'&&!other)||
    (op==='csv'&&other!==undefined&&!/^[1-6]$/.test(other)))throw Error(usage)
  const report=solve(parse(read(file)))
  if(op==='csv')return process.stdout.write(csv(report,other===undefined?report.job.cap:Number(other),rank))
  const data=JSON.stringify(report)+'\n'
  if(op==='plan')return process.stdout.write(data)
  if(data!==read(other))throw Error('Report mismatch')
  console.log('Verified')
}
try{main(process.argv.slice(2))}catch(err){
  console.error(err instanceof SyntaxError?'Invalid JSON':err.message)
  process.exitCode=1
}
