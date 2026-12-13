"use client";

import { useState } from "react";
import { type Launch } from "@/lib/domain";
import { launchUnit, logoPath, uploadedLogo } from "@/lib/logos";
import { MIN, unitPattern } from "@/lib/swap";
import { useApp } from "./state";

// Original marks for simulated projects. These identifiers cannot be Cardano asset IDs.
const examples:Record<string,[string,string]> = {
  "demo-arc":["#70f1c7","M6 24 15 6h4l8 18h-5L17 12l-3 6h4l2 4h-8l-1 2Z"],
  "demo-canopy":["#b7e978","M6 18Q7 5 26 6q1 18-14 19l-3 3-2-2L21 12 7 22Z"],
  "demo-cinder":["#ff936f","M18 3c1 10 8 10 8 17a10 10 0 0 1-20 0q0-4 5-10-1 7 2 6 5-5 5-13Zm-2 14q-7 9 0 10 7-1 0-10Z"],
  "demo-tide":["#77c4ff","M4 12Q10 6 16 11t12-1v5q-6 6-12 1T4 17Zm0 9q6-6 12-1t12-1v4q-6 6-12 1T4 25Z"],
  "demo-flux":["#f1b5ff","M17 3h9L16 14h9L8 30l5-12H6Z"],
  "demo-mesa":["#ffce76","M3 24 10 9h5l-5 15Zm10 0 5-15h4l7 15h-6l-3-8-2 8Z"],
};
const demoSymbols:Record<string,string>={ARC:"demo-arc",CNPY:"demo-canopy",CND:"demo-cinder",TIDE:"demo-tide",FLUX:"demo-flux",MESA:"demo-mesa"};
export function TokenLogo({asset,description,preview,size=36}:{asset:string;description?:string;preview?:string;size?:number}){
  const app=useApp();
  const [broken,fail]=useState<string[]>([]);
  const demo=asset.startsWith("demo-") || !!app.demo || app.host.mode==="demo";
  const id=demo?demoSymbols[asset.replace(/^demo-/,"").toUpperCase()]??asset:asset;
  const example=demo?examples[id]:undefined;
  const label=asset==="lovelace"||asset==="ada"?"ADA":asset===MIN?"MIN":asset;
  const ref=uploadedLogo(description??app.launches.find(l=>launchUnit(l)===asset)?.description);
  const sources=[preview, label==="ADA"?"/tokens/ada.png":undefined, !demo&&asset===MIN?"/tokens/min.png":undefined,
    !demo&&ref?logoPath(ref):undefined, !demo&&app.network==="preprod"&&unitPattern.test(asset)?"/artwork/token/"+asset:undefined];
  const src=sources.find((s):s is string=>!!s&&!broken.includes(s));
  const title=src?(src===preview?"Logo preview":src.includes("/launch/")?"Founder-supplied logo":label+" logo"):example?"Simulated token":"No published logo available";
  return <span className="asset-logo" style={{width:size,height:size}} title={title} data-logo={src?"image":example?"demo":"unavailable"}>
    {src ? <img key={src} width={size} height={size} alt="" src={src} decoding="async" loading="lazy" referrerPolicy="no-referrer" onError={()=>fail(prev=>prev.concat(src))}/> :
      example ? <svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="16" fill={example[0]}/><path d={example[1]} fill="#0b1d29" fillRule="evenodd"/></svg> :
      <svg viewBox="0 0 32 32" fill="none" stroke="#91abae" strokeWidth="1.5" aria-hidden="true"><path d="m16 5 10 6v11l-10 5-10-5V11Z"/><path d="m6 11 10 6 10-6M16 17v10"/></svg>}
  </span>;
}
export function LaunchLogo({launch,size}:{launch:Launch;size?:number}){
  const app=useApp();
  const logo = launch.network === "demo" && Array.isArray(app.demo?.projects) ? app.demo.projects.find(p => p?.id === launch.id)?.logo : undefined;
  return <TokenLogo asset={launchUnit(launch)} description={launch.description} size={size} preview={logo && /^data:image\/(png|webp);base64,/.test(logo) ? logo : undefined}/>;
}
