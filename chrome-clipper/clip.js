import {fillContact} from "./fill.js";
const form=document.getElementById("applicant");
const status=document.getElementById("status");
const {applicant={}}=await chrome.storage.local.get("applicant");
for (const [name,value] of Object.entries(applicant)) {
  const field=form.elements.namedItem(name);
  if (field) field.value=value;
}
async function page() {
  const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
  if (!tab?.url?.startsWith("https://")) throw Error("Open a secure employer page first.");
  return tab;
}
document.getElementById("clip").onclick=async()=>{
  try {
    const tab=await page();
    const {origin,pathname}=new URL(tab.url);
    const [selected]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:()=>window.getSelection()?.toString().slice(0,4000)||""});
    const params=new URLSearchParams({title:(tab.title||"").slice(0,160),url:(origin+pathname).slice(0,1000),description:selected.result});
    await chrome.tabs.create({url:"https://shortlist-three-pi.vercel.app/#clip?"+params});
  } catch {status.textContent="Open an HTTPS listing and try again."}
};
form.onsubmit=async event=>{
  event.preventDefault();
  try {
    const tab=await page();
    const details=Object.fromEntries(new FormData(form));
    await chrome.storage.local.set({applicant:details});
    const [result]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:fillContact,args:[details]});
    status.textContent=result.result ? "Filled "+result.result+" fields. Review and submit on the employer site." : "No single compatible form found. Fill the application manually.";
  } catch {status.textContent="Could not fill this page. Use an HTTPS employer form."}
};
document.getElementById("clear").onclick=async()=>{
  await chrome.storage.local.remove("applicant");
  form.reset();
  status.textContent="Saved details cleared.";
};
