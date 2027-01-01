// Read a monthly employer thread once per search, regardless of keyword count.
export const hiringSource = "HN · Who is hiring?";
const endpoint="https://hn.algolia.com/api/v1/search_by_date?";
const link="https://news.ycombinator.com/item?id=";
export async function hiringPosts(read, plainHTML, {roles,place,now,days,remote}) {
  const threads=await read(endpoint+"tags=story,author_whoishiring&hitsPerPage=12",hiringSource);
  const relevant=threads.hits.filter(t=>/^Ask HN: Who is hiring\?/i.test(t.title) && /^\d+$/.test(t.objectID)).slice(0,2);
  if (!relevant.length) throw Error("No hiring thread available");
  const results=await Promise.allSettled(relevant.map(async thread=>{
    const id=thread.objectID;
    const comments=await read(endpoint+"tags=comment,story_"+id+"&hitsPerPage=500",hiringSource);
    return comments.hits.flatMap(item=>{
      if (String(item.parent_id)!==id || !/^\d+$/.test(item.objectID) || !item.comment_text ||
          Date.parse(item.created_at)<now-days*86400000) return [];
      const description=plainHTML(item.comment_text.replace(/<p\b[^>]*>/gi,"\n")).trim();
      const header=description.split("\n")[0].slice(0,350);
      const parts=header.split(/\s*\|\s*|\s+[–—-]\s+/).filter(Boolean);
      if (parts.length<2 || /\b(?:position filled|no longer hiring|no longer accepting|applications closed)\b/i.test(description)) return [];
      const company=parts.shift().replace(/https?:\/\/\S+/g,"").trim().slice(0,100);
      const jobMode=/\bremote\b/i.test(header) && !/\b(?:no|not) remote\b/i.test(header) ? "Remote" : /hybrid/i.test(header) ? "Hybrid" : "On-site";
      const geography=header.toLowerCase().includes(place.toLowerCase()) ||
        (/^india$/i.test(place) && /\b(india|bengaluru|bangalore|hyderabad|mumbai|delhi|pune|gurugram)\b/i.test(header));
      const overseas=!geography && jobMode==="Remote" && remote;
      if (!company || !(geography || overseas)) return [];
      const rawTitle=parts.find(t=>/\b(engineers?|developers?|interns?|designers?|analysts?|scientists?|manager|devops|backend|frontend|full.?stack|researchers?|sales|marketing|product|sre)\b/i.test(t));
      const title=(rawTitle||parts[0]).trim().slice(0,150);
      const haystack=description.toLowerCase().replace(/[-–]/g," ");
      if (roles.length && !roles.some(role=>role.toLowerCase().split(/[\s-]+/).every(word=>haystack.includes(word)))) return [];
      return [{title,company,source:hiringSource,description,url:link+item.objectID,mode:jobMode,
        location:overseas?"Remote · verify region":place,postedAt:item.created_at,checked:true,checkRegion:overseas}];
    });
  }));
  if(results.every(r=>r.status==="rejected")) throw Error("Hiring feed unavailable");
  return results.flatMap(r=>r.status==="fulfilled"?r.value:[]);
}
