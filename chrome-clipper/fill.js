// Executed in the active tab only after the user clicks Fill.
export function fillContact(details) {
  const candidates = [];
  const names = details.name.trim().split(/\s+/);
  const values = {...details, first:names[0], last:names.slice(1).join(" ")};
  const patterns = {
    first:/^(first name|given name|firstname)$/,
    last:/^(last name|family name|lastname|surname)$/,
    name:/^(full name|applicant name|your name|name|candidate name)$/,
    email:/^(e ?mail( address)?|your email|applicant email|candidate email)$/,
    phone:/^(mobile|phone|telephone|tel|contact)( number)?$/,
    linkedin:/^linkedin( profile)?( url| link)?$/,
    portfolio:/^(portfolio|personal website|website)( url| link)?$/
  };
  for (const field of document.querySelectorAll('input')) {
    if (!["text","email","tel","url"].includes(field.type) || field.disabled || field.readOnly || field.value ||
        field.closest('[hidden],[inert],[aria-hidden=true]') || !field.getClientRects().length ||
        getComputedStyle(field).visibility!=="visible" || getComputedStyle(field).opacity==="0") continue;
    const form = field.form;
    if (form?.querySelector('input[type=password]')) continue;
    if (form && new URL(form.action,location.href).origin!==location.origin) continue;
    const raw = field.labels?.[0]?.innerText || field.getAttribute("aria-label") || field.name || field.id || field.placeholder;
    const label = raw.toLowerCase().replace(/\(optional\)|\(required\)|[*:]/g,"").replace(/[_-]+/g," ").trim();
    const key = Object.keys(patterns).find(key=>patterns[key].test(label));
    if (!key || !values[key] || (field.maxLength>=0 && values[key].length>field.maxLength)) continue;
    candidates.push({field,key,form});
  }
  const groups = [...new Set(candidates.map(c=>c.form))].filter(form=>
    candidates.some(c=>c.form===form && c.key==="email") &&
    candidates.some(c=>c.form===form && ["first","name","last"].includes(c.key)));
  if (groups.length!==1) return 0;
  const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set;
  let count=0;
  for (const {field,key,form} of candidates) {
    if (form!==groups[0] || field.value || !field.isConnected) continue;
    setter.call(field,values[key]);
    field.dispatchEvent(new Event("input",{bubbles:true}));
    field.dispatchEvent(new Event("change",{bubbles:true}));
    count++;
  }
  return count;
}
