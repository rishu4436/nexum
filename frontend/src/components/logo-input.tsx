"use client";
import { useRef, useState } from "react";
import { logoKey, logoPath } from "@/lib/logos";
import { TokenLogo } from "./token-logo";

export async function selectedLogo(file:File) {
  if(!["image/png","image/jpeg","image/webp"].includes(file.type) || file.size>2*1024*1024)
    throw new Error("Choose a PNG, JPEG or WebP up to 2 MB.");
  const bytes=new Uint8Array(await file.slice(0,12).arrayBuffer());
  const header=String.fromCharCode(...bytes);
  if(!(header.startsWith("\x89PNG\r\n\x1a\n") || header.startsWith("\xff\xd8\xff") ||
      (header.startsWith("RIFF") && header.slice(8)==="WEBP")))throw new Error("The file is not a supported image.");
  const bitmap=await createImageBitmap(file);
  try{
    if(bitmap.width<16 || bitmap.height<16 || bitmap.width*bitmap.height>16777216)throw new Error("Choose an image at least 16 pixels per side and up to 16 megapixels.");
    const canvas=document.createElement("canvas");
    canvas.width=canvas.height=256;
    const ctx=canvas.getContext("2d")!;
    const scale=256/Math.max(bitmap.width,bitmap.height);
    const w=bitmap.width*scale,h=bitmap.height*scale;
    ctx.imageSmoothingQuality="high";
    ctx.drawImage(bitmap,(256-w)/2,(256-h)/2,w,h);
    return canvas.toDataURL("image/png");
  } finally {bitmap.close();}
}
export async function uploadLogo(value:string) {
  if(!value || logoKey.test(value))return value;
  const result=await fetch("/artwork/upload",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({image:value})});
  const data=await result.json();
  if(!result.ok || !logoKey.test(data.id))throw new Error(data.error||"Logo upload failed. Your draft is still here.");
  return data.id as string;
}
export function LogoInput({value,change,busy}:{value:string;change:(v:string)=>void;busy:(flag:boolean)=>void}){
  const [error,warn]=useState("");
  const input=useRef<HTMLInputElement>(null);
  const [loading,setLoading]=useState(false);
  return <div className="logo-upload">
    <TokenLogo asset="" preview={logoKey.test(value)?logoPath(value):value} size={60}/>
    <div><strong>Token logo</strong><small>Optional · PNG, JPEG or WebP · Up to 2 MB</small>
      <small>Shown on NEXUM. Does not register the image on chain.</small>
      <input hidden aria-label="Token logo file" type="file" accept="image/png,image/jpeg,image/webp" ref={input} onChange={async e=>{
        const file=e.target.files?.[0];e.target.value="";
        if(!file)return;
        warn("");busy(true);setLoading(true);
        try{change(await selectedLogo(file));}
        catch(reason){warn(reason instanceof Error?reason.message:"Could not read the image.");}
        finally{busy(false);setLoading(false);}
      }}/>
      <div className="row wrap"><button type="button" className="button secondary" disabled={loading} onClick={()=>input.current?.click()}>{loading?"Reading…":value?"Replace logo":"Upload logo"}</button>
      {value&&<button type="button" className="text-link" disabled={loading} onClick={()=>{change("");warn("");}}>Remove logo</button>}</div>
      {error&&<small role="alert" className="negative">{error}</small>}
    </div>
  </div>;
}
