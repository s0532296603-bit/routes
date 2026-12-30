const zlib=require("zlib");
const B="https://s0532296603-bit.github.io/routes/db/";
const load=async f=>{let b=Buffer.from(await (await fetch(B+f)).arrayBuffer());if(b[0]===0x1f&&b[1]===0x8b)b=zlib.gunzipSync(b);return JSON.parse(b)};
(async()=>{
  const core=await load("core.gz"); console.log("INFO",core.version);
  const c=core.cities.find(c=>c.name==="הרצליה"); const H=await load(c.houses);
  console.log("INFO streets",JSON.stringify(Object.entries(c.streets).filter(([k])=>k.includes("פיק")).map(([k,v])=>[k,v,Object.keys(H[k]||{}).length])));
  console.log("INFO alias",JSON.stringify(Object.entries(c.alias||{}).filter(([k,v])=>k.includes("פיק")||v.includes("פיק"))));
  for(const x of core.cities) if(x.name.includes("הרצל")) console.log("INFO city",x.name,Object.keys(x.streets).length);
})();
