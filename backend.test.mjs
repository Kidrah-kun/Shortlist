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

test("draft generation uses the selected provider and returns subject and body",async t=>{
  t.mock.method(globalThis,"fetch",async (url,options)=>{
    assert.equal(new URL(url).hostname,"generativelanguage.googleapis.com");
    assert.equal(options.headers["x-goog-api-key"],"test-only");
    return Response.json({candidates:[{content:{parts:[{text:'{"subject":"Application","body":"Example message"}'}]}}]});
  });
  const result = await request("draft",{provider:"gemini",keys:{gemini:"test-only"},
    job:{company:"Example",title:"Developer",description:"Build APIs"},profile:{skills:"Python"}});
  assert.deepEqual(result,[200,{subject:"Application",body:"Example message"}]);
});

test("mocked Google authorization, delivery ledger, duplicate protection and logout",async t=>{
  const {connect,request:online} = await import("./online.js");
  const saved = new Map();
  const install = (key,value) => {
    const old = Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{value,configurable:true});
    t.after(()=>{ if(old) Object.defineProperty(globalThis,key,old); else delete globalThis[key]; });
  };
  install("window",{google:{accounts:{oauth2:{
    initTokenClient:({callback})=>({requestAccessToken:()=>callback({access_token:"mock",expires_in:120})}),
    hasGrantedAllScopes:()=>true,
  }}}});
  install("navigator",{locks:{request:(_,fn)=>fn()}});
  install("localStorage",{getItem:key=>saved.get(key)??null,setItem:(key,value)=>saved.set(key,value)});
  let deliveries = 0;
  t.mock.method(globalThis,"fetch",async (url,options)=>{
    assert.equal(options.headers.Authorization,"Bearer mock");
    if(url.endsWith("/userinfo")) return Response.json({email_verified:true,email:"sender@example.test"});
    assert.equal(url,"https://gmail.googleapis.com/gmail/v1/users/me/messages/send");
    const mime=Buffer.from(JSON.parse(options.body).raw,"base64url").toString();
    assert.match(mime,/To: recipient@example.test/);
    assert.doesNotMatch(mime,/X-Unsent:/);
    deliveries++;
    return Response.json({id:"mock-id"});
  });
  const {connectionId} = await connect("mock.apps.googleusercontent.com");
  const call=(action,data={})=>online("gmail/"+action,{body:JSON.stringify(data)});
  const batch={connectionId,limit:1,items:[{id:"test",email:"recipient@example.test",subject:"Test",body:"Hello"}]};
  assert.equal((await call("send",batch)).results[0].status,"sent");
  await call("send",batch);
  assert.equal(deliveries,1);
  assert.equal((await call("disconnect")).connected,false);
  await assert.rejects(call("send",batch),/Reconnect/);
});

import {PGlite} from "@electric-sql/pglite";
import {snapshot} from "./sync.mjs";
import {affinity} from "./resume.js";
test("backup isolation, field minimization and stale writers", async()=>{
  const db=new PGlite();
  try {
    const jobs=[{title:"Engineer",company:"Example",stage:"Saved",email:"omit"}];
    await snapshot(db,"a",jobs,0);
    assert.deepEqual((await snapshot(db,"b")).jobs,[]);
    assert.equal((await snapshot(db,"a")).jobs[0].email,undefined);
    await assert.rejects(snapshot(db,"a",jobs,0),{status:409});
    assert.equal((await snapshot(db,"a",jobs,1)).version,2);
    await assert.rejects(snapshot(db,"a",jobs,1),{status:409});
  } finally {await db.close();}
});
test("related skills and empty vectors",()=>{
  assert.equal(affinity("","React").similarity,0);
  assert.ok(affinity("React","React Python").gaps.includes("Python"));
  assert.ok(affinity("React","React").similarity>0.99);
});
test("per-instance limits",async()=>{
  const headers={host:"t",origin:"https://t","sec-fetch-site":"same-origin","content-type":"application/json","x-real-ip":"192.0.2.1"};
  for(let i=0;i<41;i++) {
    const status=await handle({headers,method:"POST",url:"/api/sync",body:{}},{setHeader(){},status(n){return {json:()=>n}}});
    assert.equal(status,i===40?429:200);
  }
});

import {cachedSearch} from "./preview.mjs";
test("coalesce only anonymous public previews",async()=>{
  let calls=0;
  const read=cachedSearch(async()=>({jobs:[++calls]}));
  const query={publicOnly:true,place:"India",type:"Any",days:7,sources:["Company career sites","AICTE Internship Portal","Unstop"]};
  await Promise.all([read(query),read(query)]);
  await read(query);
  assert.equal(calls,1);
  await read({...query,keys:{brave:"test"}});
  await read({...query,keywords:"private"});
  assert.equal(calls,3);
});

import {pipelineFile,readPipeline} from "./jobs.js";
test("local transfer excludes private fields and merges only new roles",()=>{
  const role={title:"Analyst",company:"Demo",stage:"Applied",email:"private",description:"private",url:"private"};
  const text=pipelineFile([role,role]);
  assert.ok(!text.includes("private"));
  const jobs=readPipeline(text,[]);
  assert.equal(jobs.length,1);
  assert.equal(jobs[0].stage,"Applied");
  assert.deepEqual(readPipeline(text,[{...role,company:"demo",stage:"Offer"}]),[]);
  assert.throws(()=>readPipeline(pipelineFile([role,{...role,stage:"Invalid"}]),[]));
  assert.throws(()=>readPipeline("{}",[]));
});

import {applicationDraft,contactFor,emailApplication,rankMatches,suggestedRoles} from "./applications.js";
const applicant={name:"Test Person",sender:"person@example.test",skills:"React, JavaScript",resumeText:"React JavaScript Git SQL Node.js",evidence:"I built a React project."};
const role={title:"Frontend Developer",company:"Example",description:"React. Send your CV to hiring@example.test.",url:"https://example.test/job"};
test("role suggestions and fit stay local and discard duplicate, senior and saved listings",()=>{
  assert.ok(suggestedRoles(applicant).includes("Full Stack Developer"));
  const senior={...role,title:"Senior Frontend Developer",url:role.url+"2"};
  assert.equal(rankMatches([role,role,senior],applicant,[],true).length,1);
  assert.equal(rankMatches([role],applicant,[role],true).length,0);
});
test("address extraction distinguishes application instructions, generic outreach, and unsafe or ambiguous contacts",()=>{
  const draft=applicationDraft(role,applicant,true);
  assert.ok(emailApplication(role,draft));
  assert.match(draft.body,/React project/);
  assert.match(draft.body,/Example/);
  assert.match(draft.body,/attached/);
  assert.equal(draft.email,"hiring@example.test");
  assert.equal(emailApplication(role,{email:"someone@example.test"}),false);
  assert.equal(contactFor({description:"Careers team: careers@example.test"}).direct,false);
  assert.equal(contactFor({description:"Application contact: alex@example.test"}).direct,true);
  for(const description of ["Do not email jobs@example.test","For accommodations contact hr@example.test",
     "Apply via email: support@example.test","hr@example.test and jobs@example.test","Contact: hello@example.test",
     "Send CV to no-reply@example.test"]) assert.equal(contactFor({description}),null,description);
});
test("structured public application contact stays tied to the source listing",async t=>{
  const postedAt=new Date().toISOString();
  t.mock.method(globalThis,"fetch",async url=>{
    if(String(url).includes("seeMoreJobPostings")) return new Response(`<div class="base-search-card"><a class="base-card__full-link" href="https://www.linkedin.com/jobs/view/example-123"></a><h3 class="base-search-card__title">Frontend Developer</h3><h4 class="base-search-card__subtitle">Example</h4><time datetime="${postedAt}"></time></div>`);
    return new Response(`<script type="application/ld+json">${JSON.stringify({"@type":"JobPosting",description:"React",datePosted:postedAt,applicationContact:{email:"alex@example.test"}})}</script>`);
  });
  const [code,result]=await request("discover",{sources:["LinkedIn"],publicOnly:true,keywords:"Frontend Developer",resumeSearch:true});
  assert.equal(code,200);
  assert.equal(contactFor(result.jobs[0]).email,"alex@example.test");
});

import { hiringPosts,hiringSource } from "./hiring.mjs";
import {plainHTML} from "./services.mjs";
test("employer feed keeps direct posts, filters replies and flags out-of-region remote roles",async()=>{
  const read=async url=>url.includes("author_whoishiring")
    ? {hits:[{title:"Ask HN: Who is hiring? (May)",objectID:"80"}]}
    : {hits:["80","90"].map(parent_id=>({objectID:"91",parent_id,created_at:new Date().toISOString(),
      comment_text:"Test Studio | Frontend Developer | Remote (Europe)<p>Build React interfaces.<p>To apply, email sam@example.test"}))};
  const opts={roles:["Frontend Developer"],place:"India",now:Date.now(),days:7};
  assert.equal((await hiringPosts(read,plainHTML,opts)).length,0);
  const items=await hiringPosts(read,plainHTML,{...opts,remote:true});
  assert.equal(items.length,1);
  assert.equal(items[0].source,hiringSource);
  assert.equal(items[0].checkRegion,true);
  assert.equal(contactFor(items[0]).direct,true);
});
test("draft includes a relevant résumé line without copying private contact text",()=>{
  const result=applicationDraft(role,{...applicant,evidence:"",resumeText:"Built tooling using React for test@example.test\nBuilt a React dashboard for the student council."},null);
  assert.match(result.body,/I built a React dashboard/);
  assert.ok(!result.body.includes("test@example.test"));
});

import {refine,resumeName} from "./applications.js";
test("résumé names and published recruiter inquiries stay separate from direct applications",()=>{
  assert.equal(resumeName("Alex Smith | alex@example.test"),"Alex Smith");
  assert.equal(resumeName("Software Engineer"),"");
  const job={title:"React Intern",company:"Studio",description:"Technical recruiter Jane Doe: jane@example.test"};
  assert.equal(contactFor(job).kind,"Recruiter");
  const draft=applicationDraft(job,{name:"Test Person",skills:"React"},true);
  assert.match(draft.subject,/Inquiry/);
  assert.equal(emailApplication(job,draft),false);
  assert.equal(contactFor({...job,description:"No unsolicited email. HR manager Jane: jane@example.test"}),null);
  assert.equal(contactFor({...job,description:"Recruiter Jane: jane@example.test. Recruiter Sam: sam@example.test."}),null);
});

test("result preferences combine contact, region, seniority, skills, age, pay and company filters",()=>{
  const job={company:"Studio",title:"React Intern",description:"TypeScript",location:"Delhi",postedAt:"2026-01-01",mode:"Hybrid",pay:{currency:"INR",period:"year",min:240000}};
  const a={job,fit:{score:45},contact:{kind:"Recruiter"}};
  const b={job:{...job,title:"Senior Consultant",pay:null,postedAt:"",checkRegion:true},fit:{score:75}};
  const rows=[b,a];
  for(const filters of [{channel:"Recruiter or HR"},{level:"Early career"},{excluded:"senior"},{knownPay:true,pay:20000},{regional:true},{dated:true},{required:"react,typescript",places:"delhi",companies:"studio"},{sort:"Highest INR pay",type:"Internship"}])
    assert.deepEqual(refine(rows,filters),[a]);
  assert.deepEqual(refine(rows,{blocked:"studio"}),[]);
  assert.deepEqual(refine(rows,{fit:60}),[b]);
  assert.deepEqual(refine(rows,{sort:"Recruiters first"}),[a,b]);
  assert.deepEqual(refine(rows,{days:"7",dated:true},Date.parse("2026-01-10")),[]);
});

test("public Google keys endpoint uses only Google's fixed URL and forwards no cookies",async t=>{
  const {default:keys}=await import("./api/google-keys.js");
  const res={status(code){this.code=code;return this},end(){},json(data){return data},setHeader(){}};
  t.mock.method(globalThis,"fetch",async(url,options)=>{
    assert.equal(url,"https://www.googleapis.com/oauth2/v3/certs");
    assert.equal(options.headers,undefined);
    return Response.json({keys:[{kid:"test"}]});
  });
  await keys({method:"POST"},res);
  assert.equal(res.code,405);
  assert.deepEqual(await keys({method:"GET",headers:{cookie:"fixture"}},res),{keys:[{kid:"test"}]});
});

import {readReview,attachmentFor,draftIssue} from "./jobs.js";
test("review imports preserve the original attachments, edits, and independent application stages",()=>{
  const pdf=name=>({name:name+".pdf",data:btoa("%PDF-1.7\n"+name+"\n%%EOF")});
  const role={title:"Intern",company:"Example",note:"Check availability",priority:"Review",
    channel:"Email application",subject:"Application",body:"Hello",track:"Web",link:"https://example.test/web",to:"team@example.test"};
  const file={format:"shortlist-review-v1",sender:"sender@example.test",resumes:{Web:pdf("web"),AI:pdf("ml")},
    roles:[role,{...role,track:"AI",link:"https://example.test/ml",channel:"Inquiry",body:"From [city]"},
      {...role,track:"AI",link:"https://example.test/form",channel:"Portal",to:""}]};
  const state=readReview(JSON.stringify(file),{jobs:[],drafts:{}});
  const [web,ml,portal]=state.jobs;
  assert.equal(Object.keys(state.drafts).length,2);
  assert.equal(attachmentFor(state,portal).name,"ml.pdf");
  assert.equal(attachmentFor(state,web,state.drafts[web.id]).name,"web.pdf");
  assert.equal(attachmentFor(state,web,{resumeId:ml.review.resumeId}).name,"ml.pdf");
  assert.equal(attachmentFor({...state,attachment:pdf("wrong")},web,{resumeId:"missing"}),undefined);
  assert.ok(draftIssue(ml,state.drafts[ml.id]));
  assert.ok(emailApplication(web,state.drafts[web.id]));
  assert.ok(!emailApplication(web,{email:"different@example.test"}));
  assert.ok(!emailApplication(ml,state.drafts[ml.id]));
  state.drafts[web.id].subject="Edited";
  const again=readReview(JSON.stringify(file),state);
  assert.equal(again.skipped,3);
  assert.equal(again.drafts[web.id].subject,"Edited");
  file.roles[0].link="javascript:alert(1)";
  assert.throws(()=>readReview(JSON.stringify(file),state));
});

import {outreachMatches,outreachDraft} from "./applications.js";
const profiles=[
  {...applicant,track:"Full stack",resumeId:"web",roles:"Frontend, Machine Learning"},
  {...applicant,track:"AI/ML",resumeId:"ml",roles:"Frontend, Machine Learning"}
];
test("finder targets an identified recruiter and keeps referrals separate from applications",()=>{
  const listing={...role,description:"React. Contact Jane Doe (Technical Recruiter) at jane@example.test."};
  const prefs={companies:"example",people:"Jane Doe",contact:"HR or recruiter",junior:true};
  const [row]=outreachMatches([listing],profiles,[],{},prefs);
  const {draft,channel}=outreachDraft(row,prefs);
  assert.equal(channel,"Inquiry");
  assert.equal(draft.resumeId,"web");
  assert.match(draft.body,/Hello Jane,/);
  assert.equal(draft.email,"jane@example.test");
  for(const filter of [{people:"Jan"},{companies:"Elsewhere"},{contact:"Direct application"},{type:"Internship"}])
    assert.equal(outreachMatches([listing],profiles,[],{},{...prefs,...filter}).length,0);
});
test("finder matches the attachment and skips prior addresses, unsuitable jobs and duplicates",()=>{
  const listing={...role,title:"Machine Learning Intern",description:role.description+' Subject: "Intern application [Your name]"'};
  const prefs={junior:true};
  const rows=outreachMatches([listing,{...listing,url:role.url+"2",company:"Other"}],profiles,[],{},prefs);
  assert.equal(rows.length,1);
  const {draft,channel}=outreachDraft(rows[0],prefs);
  assert.equal(draft.resumeId,"ml");
  assert.equal(channel,"Email application");
  assert.equal(draft.subject,"Intern application Test Person");
  assert.equal(outreachDraft(rows[0],{purpose:"Ask for a referral"}).channel,"Inquiry");
  assert.equal(outreachMatches([listing],profiles,[{id:"old",url:"https://example.test/old",stage:"Saved"}],{old:draft},prefs).length,0);
  for(const changes of [{title:"Sales Executive"},{description:role.description+" 5 years of experience"},{description:role.description+" Registration fee of Rs 500"},{checkRegion:true,description:role.description+" US only"}])
    assert.equal(outreachMatches([{...listing,...changes}],profiles,[],{},prefs).length,0);
});

test("public search recovers from blocked fetch without sending provider keys or retrying a rate limit",async t=>{
  const {request:online}=await import("./online.js");
  const original=globalThis.XMLHttpRequest;
  let calls=0;
  globalThis.XMLHttpRequest=class {
    open(method,url) {assert.equal(method,"POST");assert.equal(url,"/api/discover");}
    setRequestHeader(name,value) {assert.equal(value,"application/json");}
    send(body) {
      calls++;
      assert.deepEqual(JSON.parse(body).keys,{});
      this.status=200;
      this.response={jobs:[role]};
      this.onload();this.onloadend();
    }
  };
  t.after(()=>{if(original) globalThis.XMLHttpRequest=original;else delete globalThis.XMLHttpRequest;});
  const opts={body:JSON.stringify({publicOnly:true,keywords:"Frontend Developer",keys:{brave:"test"}})};
  const fetchMock=t.mock.method(globalThis,"fetch",async()=>{throw TypeError("Failed to fetch");});
  assert.deepEqual((await online("discover",opts)).jobs,[role]);
  fetchMock.mock.mockImplementation(async()=>new Response("Service unavailable",{status:503}));
  assert.deepEqual((await online("discover",opts)).jobs,[role]);
  fetchMock.mock.mockImplementation(async()=>Response.json({error:"slow down"},{status:429}));
  await assert.rejects(online("discover",opts),/Too many searches/);
  await assert.rejects(online("discover",{...opts,signal:AbortSignal.abort()}),/abort/i);
  assert.equal(calls,2);
});

test("public board contact and portal matches stay tied to individual postings and graduating batches",async t=>{
  const card=(id,batch,email="")=>`<div><p>Company ${id}</p><h2><a href="/jobs/frontend-developer-${id}">Frontend Developer</a></h2>
    <p>Company · India</p><p>Paid</p><p>Today</p>
    <dl><dd>India</dd><dd>Paid</dd><dd>Internship</dd><dd>Batch ${batch}</dd></dl>
    <p>About the role: React and JavaScript.</p>${email && '<a href="mailto:'+email+'">Email</a>'}</div>`;
  t.mock.method(globalThis,"fetch",async()=>new Response('<div aria-busy="false"><div>'+
    card("11111111","2026–2028","apply@example.test")+card("22222222","2027","wrong@example.test")+
    card("33333333","2028")+'</div></div>'));
  const query={sources:["Carrerlift"],keywords:"Frontend",publicOnly:true,contactSearch:true,includePortals:true};
  const [status,data]=await request("discover",query);
  assert.equal(status,200);
  assert.equal(data.jobs.length,3);
  const rows=outreachMatches(data.jobs,profiles,[],{},{graduation:"2028",includePortals:true});
  assert.equal(rows.length,2);
  assert.equal(rows[0].contact.email,"apply@example.test");
  assert.equal(rows[1].contact,null);
  assert.equal(outreachMatches(data.jobs,profiles,[],{},{graduation:"2028"}).length,1);
  assert.equal((await request("discover",{...query,includePortals:false}))[1].jobs.length,2);
});

test("read-only search resource requires same-origin and strips all non-public fields",async t=>{
  const {publicFilters}=await import("./discovery.js");
  const query={sources:["AICTE Internship Portal"],keywords:"React",keys:{brave:"secret"},resumeText:"private",people:"Name",publicOnly:false};
  assert.deepEqual(publicFilters(query),{sources:query.sources,keywords:"React",publicOnly:true});
  assert.throws(()=>publicFilters({...query,companies:"name@example.test"}));
  t.mock.method(globalThis,"fetch",async()=>Response.json({items:[]}));
  const get=(action,site)=>{
    const res={setHeader(){},status(n){this.code=n;return this},json(){return this.code}};
    return handle({url:"/api/"+action+"?filters="+encodeURIComponent(JSON.stringify(query)),method:"GET",headers:{"sec-fetch-site":site}},res);
  };
  assert.equal(await get("discover","same-origin"),200);
  assert.equal(await get("public-listings.json","same-origin"),200);
  assert.equal(await get("discover","cross-site"),403);
  assert.equal(await get("draft","same-origin"),405);
});

test("public module encodes untrusted listing text as data",async t=>{
  const title='</script> \"; throw Error("unexpected") //';
  t.mock.method(globalThis,"fetch",async()=>Response.json({items:[{title,organization:"Example",id:"123",location:"India",description:"React"}]}));
  const res={setHeader(){},status(n){assert.equal(n,200);return this},send(body){return body}};
  const query={sources:["AICTE Internship Portal"],includeUndated:true};
  const source=await handle({url:"/public-listings.js?filters="+encodeURIComponent(JSON.stringify(query)),method:"GET",headers:{"sec-fetch-site":"same-origin"}},res);
  assert.ok(!source.includes("</script>"));
  const result=JSON.parse(JSON.parse(source.slice("export default JSON.parse(".length,-2)));
  assert.equal(result.jobs[0].title,title);
});

test("free feeds enforce host, date, geography and role filters and share simultaneous searches",async t=>{
  const now=new Date().toISOString();
  const base={title:"Full-stack Developer",companyName:"Example",locationRestrictions:["India"],guid:"https://himalayas.app/companies/example/jobs/web",pubDate:Date.now()/1000};
  let calls=0;
  t.mock.method(globalThis,"fetch",async url=>{
    calls++;
    const host=new URL(url).hostname;
    if(host==="himalayas.app")return Response.json({jobs:[base,{...base,guid:"https://evil.test/companies/example/jobs/web"},
      {...base,guid:base.guid+"2",locationRestrictions:["USA"]},{...base,guid:base.guid+"3",expiryDate:1}]});
    if(host==="api.lever.co")return Response.json([{text:base.title,hostedUrl:"https://jobs.lever.co/cred/12345678-1234-1234-1234-123456789012",createdAt:Date.now(),categories:{location:"Bengaluru"}}]);
    if(host==="api.ashbyhq.com")return Response.json({jobs:[{title:base.title,jobUrl:"https://jobs.ashbyhq.com/sarvam/12345678-1234-1234-1234-123456789012",location:"Delhi",publishedAt:now}]});
    if(host==="remoteok.com")return Response.json([{legal:"Terms"},{position:base.title,url:"https://remoteok.com/remote-jobs/123",company:"Example",location:"Worldwide",date:now}]);
    if(host==="jobicy.com")return Response.json({jobs:[{jobTitle:base.title,companyName:"Example",url:"https://jobicy.com/jobs/12-test",jobGeo:"India",pubDate:now}]});
    if(host==="remotive.com")return Response.json({jobs:[{title:base.title,company_name:"Example",url:"https://remotive.com/remote-jobs/software-dev/web",candidate_required_location:"Worldwide",publication_date:now}]});
    throw Error("Unexpected host");
  });
  const query={publicOnly:true,keywords:"Full Stack",sources:["Remote OK","Jobicy","Himalayas","Remotive","Lever","Ashby"]};
  const runs=await Promise.all([request("discover",query),request("discover",query)]);
  for(const [status,r] of runs){
    assert.equal(status,200);
    assert.equal(r.jobs.length,6);
    assert.equal(new Set(r.jobs.map(j=>j.source)).size,6);
  }
  assert.equal(calls,6);
});
test("MyInternships reads one directory for multiple roles and parses absolute dates",async t=>{
  const stamp=new Date().toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"});
  const mock=t.mock.method(globalThis,"fetch",async url=> {
    if(!url.endsWith("/internships"))return new Response("<html>Listing</html>");
    return new Response(`<a href="/internships/123456789012345678901234"><span>Example</span><h3>Full-stack Intern</h3><span>Posted ${stamp}</span></a>`);
  });
  const [,r]=await request("discover",{publicOnly:true,keywords:"Full Stack, AI",sources:["MyInternships.in"]});
  assert.equal(r.jobs.length,1);
  assert.equal(mock.mock.calls.filter(c=>c.arguments[0].endsWith("/internships")).length,1);
});
test("rate limits stop further board queries without losing completed results",async t=>{
  const mock=t.mock.method(globalThis,"fetch",async()=>new Response("",{status:429}));
  const query={publicOnly:true,keywords:"Machine Learning, Software Developer",sources:["Carrerlift"]};
  for(const term of ["India","Delhi"]){
    const [,r]=await request("discover",{...query,place:term});
    assert.match(r.coverage[0].status,/HTTP 429/);
  }
  assert.equal(mock.mock.calls.length,1);
});

import {assignResumes, recommendedResume, makeMessage} from "./jobs.js";

test("manual and existing drafts keep the right PDF through reload, review and unsent export",()=>{
  const resumes={web:{name:"Full_Stack.pdf",data:btoa("web file")},ml:{name:"AI_ML.pdf",data:btoa("ml file")}};
  const jobs=[{id:"1",title:"Applied AI Intern"},{id:"2",title:"Software Engineering Intern",description:"Full stack / AI track"},
    {id:"3",title:"React Developer"},{id:"4",title:"AI Intern",outreach:"Sent"},{id:"5",title:"Intern"}];
  const message={subject:"Edited",body:"Preserve my edits",email:"hr@example.test"};
  const drafts=Object.fromEntries(jobs.map(job=>[job.id,{...message}]));
  drafts["3"].resumeId="ml";
  const state=JSON.parse(JSON.stringify(assignResumes({jobs,drafts,resumes})));
  assert.equal(assignResumes(state),state);
  assert.deepEqual(jobs.map(j=>state.drafts[j.id].resumeId),["ml","web","ml",undefined,undefined]);
  for (const job of jobs.slice(0,3)) {
    const draft=state.drafts[job.id],file=attachmentFor(state,job,draft);
    assert.equal(draft.body,message.body);
    const eml=makeMessage(draft,file);
    assert.match(eml,/X-Unsent: 1/);
    assert.ok(eml.includes(file.name) && eml.includes(file.data));
    assert.ok(!eml.includes(file===state.resumes.web?resumes.ml.data:resumes.web.data));
  }
});

test("ambiguous senders or duplicate tracks require manual choice",()=>{
  const jobs=["a","b"].map(id=>({id,review:{sender:id+"@example.test",resumeId:id,track:"AI/ML"}}));
  const resumes={a:{name:"a.pdf",data:"YQ=="},b:{name:"b.pdf",data:"Yg=="}};
  const state={jobs,resumes},job={title:"AI internship"};
  assert.equal(recommendedResume(state,job),"");
  assert.equal(recommendedResume({...state,profile:{sender:"a@example.test"}},job),"a");
  assert.equal(recommendedResume({...state,jobs:jobs.map(j=>({...j,review:{...j.review,sender:"a@example.test"}}))},job),"");
});

test("held contacts cannot enter review and multiline application instructions are recognized",()=>{
  const job={description:"To apply, send your CV to:\nteam@example.test"};
  const contact=contactFor(job);
  assert.equal(contact.direct,true);
  const draft={email:contact.email,subject:"Hello",body:"Application"};
  assert.ok(draftIssue(job,{...draft,holdContact:"on"}));
  assert.equal(draftIssue(job,draft),"");
  assert.equal(contactFor({description:"For accommodations send your CV to:\nteam@example.test"}),null);
});

test("a throttled first query still returns cached later keywords without retrying the board",async t=>{
  const card='<div class="base-search-card"><a class="base-card__full-link" href="https://www.linkedin.com/jobs/view/test-567"></a><h3 class="base-search-card__title">React Developer</h3><h4 class="base-search-card__subtitle">Example</h4></div>';
  const mock=t.mock.method(globalThis,"fetch",async url=>String(url).includes("keywords=DevOps") ?
    new Response("",{status:429}) : new Response(card));
  const filters={sources:["LinkedIn"],publicOnly:true,includeUndated:true};
  await request("discover",{...filters,keywords:"React Developer"});
  const prior=mock.mock.calls.length;
  const [,result]=await request("discover",{...filters,keywords:"DevOps, React Developer"});
  assert.match(result.coverage[0].status,/429/);
  assert.equal(mock.mock.calls.length,prior+1);
  assert.equal(result.jobs[0].title,"React Developer");
});

test("HireDoor and FirstHire produce source-linked drafts with matching attachments and no sends",async t=>{
  const hire="https://hiredoor.in/jobs/frontend-intern-123abc";
  const first="/jobs/machine-learning-intern-example-"+"a".repeat(64);
  const rejected=["abc123","bad123","bad456","bad789"];
  const now=new Date().toISOString();
  const mock=t.mock.method(globalThis,"fetch",async (url,opts)=>{
    assert.equal(opts.redirect,"error");
    const u=new URL(url);
    assert.ok(["hiredoor.in","getfirsthire.com"].includes(u.hostname));
    if (u.pathname==="/sitemap-jobs.xml") return new Response([hire,...rejected.map(id=>hire.replace("123abc",id)),
      "https://other.test/jobs/frontend-intern-012345"].map(link=>"<loc>"+link+"</loc>").join(""));
    if (u.hostname==="hiredoor.in") {
      const data={"@type":"JobPosting",url,title:"Frontend Intern",description:"React and JavaScript. Use the subject “Frontend Intern - [Your Name]”.",
        hiringOrganization:{name:"Example"},educationRequirements:{description:"Graduating batch 2026–2028"},
        datePosted:now,jobLocationType:"TELECOMMUTE",validThrough:url.endsWith("abc123")?"2000-01-01":undefined};
      const address=url.endsWith("bad789")?"info@hiredoor.in":"apply@example.test";
      const link='<span>How to apply</span><span></span><span>Mail to<!-- --> <a href="mailto:'+address+'?subject=Example">'+
        (url.endsWith("bad123")?"other@example.test":address)+'</a></span>';
      return new Response('<script type="application/ld+json">'+JSON.stringify(data)+'</script>'+
        '<a href="mailto:info@hiredoor.in">Report job</a>'+link+(url.endsWith("bad456")?link.replaceAll("apply@","two@"):""));
    }
    if (u.pathname==="/sitemap-jobs-in.xml") return new Response("<loc>https://getfirsthire.com"+first+"</loc>");
    if (u.pathname===first) return new Response('<article><h1>Machine Learning Intern</h1><p>Lab</p>'+
      '<div class="prose-job"><p>Python, machine learning and NLP.</p></div>'+
      '<div class="prose-job"><p>Mail your CV to talent@lab.test with the subject title “Application for ML Intern”.</p></div>'+
      '<footer>Send CV to ignore@example.test</footer></article>');
    return new Response('<a href="'+first+'"><h2>Machine Learning Intern</h2><p>Lab · Delhi, India</p></a>');
  });
  const query={sources:["HireDoor","FirstHire"],publicOnly:true,contactSearch:true,includeUndated:true,keywords:"Frontend, Machine Learning",type:"Internship"};
  const [code,r]=await request("discover",query);
  assert.equal(code,200);
  assert.equal(r.jobs.length,2);
  const people=[profiles[0],{...profiles[1],skills:"Python, NLP",evidence:"I built a Python classifier."}];
  const prefs={graduation:"2028",roles:query.keywords,type:"Internship"};
  const matches=outreachMatches(r.jobs,people,[],{},prefs);
  assert.equal(matches.length,2);
  for (const match of matches) {
    const {draft,channel}=outreachDraft(match,prefs);
    const web=match.job.source==="HireDoor";
    assert.equal(draft.email,web?"apply@example.test":"talent@lab.test");
    assert.equal(draft.subject,web?"Frontend Intern - Test Person":"Application for ML Intern");
    assert.equal(channel,"Email application");
    assert.equal(draft.contactSource,match.job.url);
    assert.equal(draft.resumeId,web?"web":"ml");
    const file={name:draft.resumeId+".pdf",data:btoa("synthetic pdf")};
    const message=makeMessage(draft,attachmentFor({resumes:{[draft.resumeId]:file}},match.job,draft));
    assert.match(message,/X-Unsent: 1/);
    assert.ok(message.includes(file.name));
  }
  const prior=mock.mock.calls.length;
  await request("discover",query);
  assert.equal(mock.mock.calls.length,prior);
  assert.equal(outreachMatches(r.jobs,people,[],{},{...prefs,graduation:"2030"}).length,1);
  assert.ok(mock.mock.calls.every(call=>!call.arguments[1].method || call.arguments[1].method==="GET"));
});
