import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, expect, it, vi } from "vitest";
import { cleanDescription, uploadedLogo, withLogo } from "../logos";
import { assetSymbol } from "../markets";
import { artworkUrl, loadLogo, logoDigest, metadataImage, normaliseLogo, storeLogo } from "./logos";
vi.mock("server-only",()=>({}));
const unit="a1".repeat(28)+"0014df104e49474854";
const png=()=>sharp({create:{width:80,height:48,channels:3,background:"#234567"}}).png().toBuffer();
afterEach(()=>vi.unstubAllEnvs());
it("resolves a registry image by exact subject and reads segmented on-chain data",async()=>{
  const source=(await png()).toString("base64");
  const expected=await normaliseLogo(Buffer.from(source,"base64"));
  expect(await metadataImage({subject:unit,logo:{value:source}},unit)).toEqual(expected);
  expect(await metadataImage({subject:unit,logo:{value:source}},unit+"aa")).toBeNull();
  expect(await metadataImage({onchain_metadata:{image:["data:image/png;base64,",source]}},unit)).toEqual(expected);
  expect(assetSymbol(unit)).toBe("NIGHT");
});
it("handles bare CIDs and IPFS scheme or gateway paths with the same fixed gateway",()=>{
  const cid="QmVN8r8vCS873SyLMNcD7zXW6JKj8t6vcyJvgiyJk6cbqZ";
  for(const prefix of ["","ipfs://","https://example.org/ipfs/"])expect(artworkUrl(prefix+cid)).toBe("https://ipfs.filebase.io/ipfs/"+cid);
  expect(artworkUrl("https://example.org/token.png")).toBeUndefined();
  expect(artworkUrl("file:///test")).toBeUndefined();
});
it("rejects invalid, oversized and active formats",async()=>{
  for(const file of [Buffer.from("not an image"),Buffer.alloc(2097153),Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"></svg>')])
    await expect(normaliseLogo(file)).rejects.toThrow();
});
it("persists normalized images by content and round-trips legacy profile descriptions",async()=>{
  const dir=await mkdtemp(join(tmpdir(),"nexum-logo-"));
  vi.stubEnv("NEXUM_DATA_DIR",dir);vi.stubEnv("BLOB_READ_WRITE_TOKEN","");vi.stubEnv("VERCEL","");
  try{
    const bytes=await normaliseLogo(await png());
    expect(await sharp(bytes).metadata()).toMatchObject({format:"webp",width:256,height:256});
    const id=await storeLogo(bytes);
    expect(id).toBe(logoDigest(bytes));
    const profile=withLogo("Public profile",id);
    expect(cleanDescription(profile)).toBe("Public profile");
    expect(await loadLogo(uploadedLogo(profile)!)).toEqual(bytes);
    expect(withLogo(profile,"")).toBe("Public profile");
    expect(()=>withLogo("a".repeat(350),id)).toThrow();
    expect(await loadLogo("../wrong")).toBeNull();
  }finally{await rm(dir,{recursive:true,force:true});}
});
