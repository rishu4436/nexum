// Referral storage is scoped to the current origin and environment.
const liveKey = "nexum.preprod.invite";
export const demoInvite = /^demo-[a-z0-9-]{1,70}$/;
export function liveInviter() {
  const query = new URLSearchParams(location.search).get("ref");
  try {
    if (query && /^[0-9a-f]{56}$/.test(query) && !sessionStorage.getItem(liveKey)) sessionStorage.setItem(liveKey,query);
    const code=sessionStorage.getItem(liveKey);
    return code && /^[0-9a-f]{56}$/.test(code) ? code : undefined;
  } catch { return query && /^[0-9a-f]{56}$/.test(query) ? query : undefined; }
}

export function demoProfileKey() {
  try {
    const invite=new URLSearchParams(location.search).get("practice");
    if(invite && demoInvite.test(invite)) sessionStorage.setItem("nexum.demo.practice",invite);
    const profile=sessionStorage.getItem("nexum.demo.practice");
    if(profile && demoInvite.test(profile)) return "nexum.demo.guest."+profile;
  } catch { /* Embedded previews can have storage disabled. */ }
  return "nexum.demo.v1";
}

export const demoCode = (startedAt:number) => "demo-"+startedAt.toString(36);
export function demoCreditKey(code:string) { return "nexum.demo.referral.credit."+code; }
export function creditDemoPurchase() {
  const inviter=sessionStorage.getItem("nexum.demo.practice");
  if(inviter && demoInvite.test(inviter)) localStorage.setItem(demoCreditKey(inviter),"1");
}
