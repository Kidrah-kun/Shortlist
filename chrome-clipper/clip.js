chrome.action.onClicked.addListener(tab=>{
  if (!/^https?:/.test(tab.url)) return;
  const {origin,pathname}=new URL(tab.url);
  const params=new URLSearchParams({title:tab.title.slice(0,160),url:(origin+pathname).slice(0,1000)});
  chrome.tabs.create({url:"https://shortlist-three-pi.vercel.app/#clip?"+params});
});
