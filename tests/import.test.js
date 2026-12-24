const {JSDOM}=require("jsdom");const fs=require("fs");
const store={"data/users/u/old":{type:"Expense",cents:500,cat:"Food",date:"2026-12-01",note:""}},subs=[];
const snap=p=>({docs:Object.keys(store).filter(k=>k.startsWith(p+"/")&&!k.slice(p.length+1).includes("/")).map(k=>({id:k.slice(p.length+1),data:()=>store[k]})),metadata:{fromCache:false}});
const db={collection:p=>({onSnapshot:f=>{subs.push([p,f]);f(snap(p))},doc:i=>({set:async d=>{store[p+"/"+i]=d;subs.forEach(([p,f])=>f(snap(p)))},delete:async()=>{delete store[p+"/"+i];subs.forEach(([p,f])=>f(snap(p)))}})})};
const errs=[];const dom=new JSDOM(fs.readFileSync("src/index.html","utf8"),{runScripts:"dangerously",beforeParse(w){w.TextDecoder=TextDecoder;w.claude={use:async n=>n==="db"?db:n==="user"?{id:async()=>"u"}:null};w.onerror=m=>errs.push(m)}});
const w=dom.window,$=i=>w.document.getElementById(i);
setTimeout(async()=>{
 const csv='"Date","Type","From","To","Amount","Currency","Note"\n"12/05/2026","Expense","Cash","Food","19.56","BGN","a, b"\n"06.12.2026","Income","Salary","Cash","1,000.00","EUR",""\n\n"Name","Balance"\n"Cash","5"\n';
 const b=Buffer.from(csv);Object.defineProperty($("file"),"files",{value:[{arrayBuffer:async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.length)}]});
 await $("file").onchange();console.log($("preview").textContent);await $("go").onclick();console.log($("msg").textContent,"|",$("io").textContent,"|",$("Saccount").textContent,"|",$("ys").textContent,errs)},100);
