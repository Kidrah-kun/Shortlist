import test from "node:test";
import assert from "node:assert/strict";
import handle from "./api/[action].js";

async function request(action,body,origin="https://shortlist.test") {
  const headers = { host:"shortlist.test", origin, "sec-fetch-site":"same-origin", "content-type":"application/json" };
  const res = { setHeader(){}, status(n){this.code=n;return this}, json(data){return [this.code,data]} };
  return handle({method:"POST",url:"/api/"+action,headers,body},res);
}

test("rejects cross-origin, unsupported, oversized and malformed requests",async()=>{
  assert.equal((await request("discover",{},"https://another.example"))[0],403);
  assert.equal((await request("gmail/send",{}))[0],404);
  assert.equal((await request("draft",{value:"a".repeat(180001)}))[0],413);
  assert.equal((await request("discover",{sources:[]}))[0],400);
});
test("provider credentials are request-scoped",async t=>{
  const input = {provider:"groq",resumeText:"Python SQL React TypeScript Node.js and Express"};
  t.mock.method(globalThis,"fetch",async (url,options)=>{
    assert.equal(new URL(url).hostname,"api.groq.com");
    assert.equal(options.headers.Authorization,"Bearer test-only");
    return Response.json({choices:[{message:{content:'{"skills":["Python"],"roles":[]}'}}]});
  });
  const [withKey,without] = await Promise.all([request("resume-roles",{...input,keys:{groq:"test-only"}}),request("resume-roles",input)]);
  assert.equal(withKey[0],200);
  assert.equal(without[0],400);
  assert.ok(!JSON.stringify(withKey).includes("test-only"));
});
test("job search keeps verified employer links and drops unrelated destinations",async t=>{
  t.mock.method(globalThis,"fetch",async url=>Response.json({jobs:url.includes("/stripe/")?
    ["stripe.com","other.example"].map(host=>({title:"Web developer",absolute_url:"https://"+host+"/jobs/search?gh_jid=123",location:{name:"India"},first_published:new Date().toISOString(),content:"React"})):[]}));
  const [code,{jobs}]=await request("discover",{sources:["Company career sites"],publicOnly:true});
  assert.equal(code,200);assert.equal(jobs.length,1);assert.equal(new URL(jobs[0].url).hostname,"stripe.com");
});
