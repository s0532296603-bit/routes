const fs=require("fs"),zlib=require("zlib"),vm=require("vm");
const B="https://s0532296603-bit.github.io/routes/db/";
const load=async f=>{let b=Buffer.from(await (await fetch(B+f)).arrayBuffer());if(b[0]===0x1f&&b[1]===0x8b)b=zlib.gunzipSync(b);return JSON.parse(b)};
(async()=>{
  const app=fs.readFileSync("app_t.js","utf8"), route=fs.readFileSync("route_t.js","utf8");
  const pick=name=>{const i=app.indexOf("const "+name+" =");return app.slice(i,app.indexOf(";\n",app.indexOf(name==="norm"?".toLowerCase()":name==="loose"?"return k.length":"indexOf(c.toLowerCase())",i))+2)};
  const norm=x=>ctx.norm(x); const ctx={}; vm.createContext(ctx);
  vm.runInContext("var core;"+[pick("norm"),pick("loose"),pick("houseKey")].join("\n")+route.slice(0,route.indexOf("/* ---------- screen"))+";this.P=parseAddress;this.norm=norm;this.set=c=>core=c;",ctx);
  const core=await load("core.gz"); ctx.set(core);
  let seed=7; const rnd=n=>(seed=(seed*48271)%2147483647)%n;
  const cities=core.cities.filter(c=>c.houses), all=[];
  for(const c of cities){const H=await load(c.houses);for(const [k,st] of Object.entries(H)) if(k&&c.streets[k]) for(const n of Object.keys(st)) if(/^\d+$/.test(n)) all.push([c,k,n]);}
  const old={}; vm.createContext(old);
  const route0=fs.readFileSync("route_o.js","utf8");
  vm.runInContext("var core;"+[pick("norm"),pick("loose"),pick("houseKey")].join("\n")+route0.slice(0,route0.indexOf("/* ---------- screen"))+";this.P=parseAddress;this.set=c=>core=c;",old); old.set(core);
  const first=["דני","משה","יעל","רחל","דוד","נועה","אבי"], last=["כהן","לוי","ביאליק","אלון","שקד","שרון","גולן","מזרחי","פרץ","ברק","הדר","אביטן"];
  const nm=()=>first[rnd(first.length)]+" "+last[rnd(last.length)];
  const formats={"plain":(s,n,c)=>`${s} ${n}, ${c}`,"name, address":(s,n,c)=>`${nm()}, ${s} ${n}, ${c}`,"name phone address":(s,n,c)=>`${nm()} 050-1234567 ${s} ${n} ${c}`,
   "address - name":(s,n,c)=>`${s} ${n} ${c} - ${nm()}`,"order,name,city,street,num":(s,n,c)=>`1043, ${nm()}, ${c}, ${s}, ${n}`,"name: address":(s,n,c)=>`${nm()}: ${s} ${n} ${c}`,
   "misspelled street":(s,n,c)=>`${nm()}, ${s.slice(0,-1)}צק ${n}, ${c}`};
  const sample=Array.from({length:2000},()=>all[rnd(all.length)]);
  for(const [tag,ctxx] of [["OLD",old],["NEW",ctx]]){ seed=11;
    for(const [name,f] of Object.entries(formats)){
      let ok=0,wrong=0,ex=[];
      for(const [c,k,n] of sample){const line=f(c.streets[k][0],n,c.name), r=ctxx.P(line,"");
        if(r.city===c.name&&r.street===c.streets[k][0]&&r.num===n){ok++;continue}
        const isStreet=c.streets[norm(r.street)]!==undefined; if(isStreet&&r.street!==c.streets[k][0]) wrong++;
        if(ex.length<4) ex.push(line+" => "+r.city+" | "+r.street+" | "+r.num);}
      console.log("INFO",tag,name,"ok",ok,"otherStreet",wrong,"of",sample.length); if(tag==="NEW") ex.forEach(e=>console.log("INFO   ",e));
    }
  }
})();
