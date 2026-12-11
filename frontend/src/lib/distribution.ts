import { z } from "zod";
import { safeSlug } from "./domain";
import { logoKey } from "./logos";

export const designSchema = z.object({
  accent: z.string().regex(/^#[0-9a-f]{6}$/i),
  theme: z.enum(["dark","light","auto"]),
  mode: z.enum(["inline","modal","floating"]),
  corner: z.enum(["left","right"]),
  icon: z.enum(["solid","ring","outline"]),
  wallpaper: z.union([z.literal(""), z.string().regex(logoKey)]),
  lots: z.string().regex(/^[1-9]\d{0,7}$/),
  site: z.string().max(255).refine(v=>{
    if(!v)return true;
    try {const u=new URL(v);return /^[a-z0-9.-]+$/i.test(u.hostname) && u.protocol==="https:" && u.origin===v && !u.username && !u.password;}
    catch{return false;}
  },"Use a single HTTPS origin, for example https://project.example")
}).strict();
export type Design=z.infer<typeof designSchema>;
export const defaults:Design={accent:"#71f0c2",theme:"dark",mode:"inline",corner:"right",icon:"solid",wallpaper:"",lots:"1",site:""};
export const designInput=z.object({campaign:safeSlug.or(z.literal("")),design:designSchema});
export const visitInput=z.object({campaign:safeSlug.or(z.literal("")),session:z.uuid(),event:z.enum(["visit","quote"])});
export type Totals={campaign:string;visits:number;quotes:number;receipts:number;wallets:number;principal:string;points:number};
export function campaignId(value?:string) {return safeSlug.safeParse(value).success?value!:"";}
export function contrast(hex:string){
  const [r,g,b]=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4);
  return .2126*r+.7152*g+.0722*b>.179?"#041016":"#ffffff";
}
export function shareParams(network:string,campaign:string,d:Design){
  const p=new URLSearchParams({network,lots:d.lots});
  if(campaignId(campaign))p.set("campaign",campaign);
  if(network==="demo"){
    p.set("demo","1");p.set("accent",d.accent);p.set("theme",d.theme);
  }
  return p;
}
export function widgetSnippet(origin:string,sale:string,network:string,campaign:string,d:Design,logo=""){
  const attrs={sale,network,campaign:campaignId(campaign),theme:d.theme,mode:d.mode,corner:d.corner,icon:d.icon,accent:d.accent,"default-amount":d.lots,logo};
  const fields=Object.entries(attrs).filter(([,v])=>v).map(([k,v])=>k+'="'+v.replace(/&/g,"&amp;").replace(/"/g,"&quot;").replace(/</g,"&lt;")+'"');
  return '<script src="'+new URL(origin).origin+'/sdk/v1/nexum.js" defer></script>\n<nexum-widget '+fields.join(" ")+'></nexum-widget>';
}
