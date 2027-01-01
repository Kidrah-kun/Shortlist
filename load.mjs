import handle from "./api/[action].js";
import assert from "node:assert/strict";
const headers={host:"qa",origin:"https://qa","sec-fetch-site":"same-origin","content-type":"application/json"};
const times=[];
for(let i=0;i<50;i++) await Promise.all(Array.from({length:20},async()=>{
  const start=performance.now();
  const status=await handle({method:"POST",url:"/api/sync",headers,body:{}},{setHeader(){},status(code){return {json:()=>code}}});
  assert.equal(status,200);
  times.push(performance.now()-start);
}));
console.log("1000 local config handler calls, concurrency 20, p95 ms",times.sort((a,b)=>a-b)[949]);
