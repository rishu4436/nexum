import type { Launch } from "./domain";

export const logoKey = /^[A-Za-z0-9_-]{43}$/;
const suffix = /\n\[NEXUM logo ([A-Za-z0-9_-]{43})\]$/;
export const uploadedLogo = (description?:string) => description?.match(suffix)?.[1];
export const cleanDescription = (description:string) => description.replace(suffix,"");
export function withLogo(description:string, id?:string) {
  if(id && !logoKey.test(id)) throw new Error("Choose a valid token logo.");
  const value = cleanDescription(description).trim() + (id ? "\n[NEXUM logo "+id+"]" : "");
  if (value.length>360) throw new Error("Shorten the description or links by "+(value.length-360)+" characters to fit your logo reference.");
  return value;
}
export function launchUnit(launch:Launch){
  return launch.network==="demo" ? launch.id : launch.policyId+launch.assetNameHex;
}
export const logoPath=(id:string)=>"/artwork/launch/"+id;
