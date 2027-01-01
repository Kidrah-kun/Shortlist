// Exactly one public request shape. Never cache user filters or provider credentials.
const criteria = {publicOnly:true,place:"India",type:"Any",days:7,sources:["Company career sites","AICTE Internship Portal","Unstop"]};
export function cachedSearch(search) {
  let pending, value, expires=0;
  return async input=>{
    const {keys,...filters}=input;
    if (Object.keys(keys||{}).length || JSON.stringify(filters)!==JSON.stringify(criteria)) return search(input);
    if (Date.now()<expires) return value;
    pending ??= search({...criteria,keys:{}}).then(result=>{
      if (result.jobs.length) {
        value=result;
        expires=Date.now()+120000;
      }
      return result;
    }).finally(()=>{pending=null;});
    return pending;
  };
}
