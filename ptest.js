const fs=require("fs"),zlib=require("zlib"),vm=require("vm");
const B="https://s0532296603-bit.github.io/routes/db/";
const load=async f=>{let b=Buffer.from(await (await fetch(B+f)).arrayBuffer());if(b[0]===0x1f&&b[1]===0x8b)b=zlib.gunzipSync(b);return JSON.parse(b)};
(async()=>{
  const app=fs.readFileSync("app_t.js","utf8"), route=fs.readFileSync("route_t.js","utf8");
  const pick=name=>{const i=app.indexOf("const "+name+" =");return app.slice(i,app.indexOf(";\n",app.indexOf(name==="norm"?".toLowerCase()":name==="loose"?"return k.length":"indexOf(c.toLowerCase())",i))+2)};
  const ctx={}; vm.createContext(ctx);
  vm.runInContext("var core;"+[pick("norm"),pick("loose"),pick("houseKey")].join("\n")+route.slice(0,route.indexOf("/* ---------- screen"))+";this.P=parseAddress;this.set=c=>core=c;",ctx);
  const core=await load("core.gz"); ctx.set(core);
  let seed=7; const rnd=n=>(seed=(seed*48271)%2147483647)%n;
  const cities=core.cities.filter(c=>c.houses), all=[];
  for(const c of cities){const H=await load(c.houses);for(const [k,st] of Object.entries(H)) if(k&&c.streets[k]) for(const n of Object.keys(st)) if(/^\d+$/.test(n)) all.push([c,k,n]);}
  const formats={"street num, city":(s,n,c)=>`${s} ${n}, ${c}`,"city street num":(s,n,c)=>`${c} ${s} ${n}`,"chat+phone+apt":(s,n,c)=>`[31/12/2026, 08:14] דוד לוי: רחוב ${s} ${n} דירה 4, ${c} 054-1234567`,"street, num, city":(s,n,c)=>`${s}, ${n}, ${c}`};
  const sample=Array.from({length:3000},()=>all[rnd(all.length)]);
  for(const [name,f] of Object.entries(formats)){
    let ok=0,city=0,ex=[]; const t=Date.now();
    for(const [c,k,n] of sample){const line=f(c.streets[k][0],n,c.name), r=ctx.P(line,"");
      if(r.city===c.name){city++; if(r.street===c.streets[k][0]&&r.num===n){ok++;continue}}
      if(ex.length<8) ex.push(line+" => "+r.city+" | "+r.street+" | "+r.num);}
    console.log("INFO",name,"ok",ok,"city",city,"of",sample.length,"ms",Date.now()-t); ex.forEach(e=>console.log("INFO   ",e));
  }
})();
