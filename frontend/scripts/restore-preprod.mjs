// One-time recovery only. A missing or conflicting live snapshot is never overwritten.
import {DatabaseSync,backup} from "node:sqlite";
import {readFileSync,rmSync,mkdtempSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {gzipSync,gunzipSync} from "node:zlib";
import {get,put} from "@vercel/blob";
import {createHash} from "node:crypto";
const path="studio/preprod/launch-v1.db.gz";
const anchor="preprod-v2-6fc04f1095e22d6d0e33e46a4e033b23321672c8731ea88de240bd0f34cb3626-0";
const target=process.env.NEXUM_EXPECT_STORE;
if(!target||!process.env.BLOB_READ_WRITE_TOKEN?.includes("_"+target+"_"))throw new Error("No verified target store.");
const source=new DatabaseSync(process.argv[2],{readOnly:true});
const dir=mkdtempSync(join(tmpdir(),"nexum-preprod-import-"));
try{
  const file=join(dir,"studio.sqlite");
  await backup(source,file);
  source.close();
  const db=new DatabaseSync(file);
  const counts={};
  try{
    if(!db.prepare("SELECT id FROM projects WHERE network='preprod' AND published=1 AND launch_id=?").get(anchor))throw new Error("Unexpected launch database");
    db.prepare("SELECT project,campaign,data FROM brand_settings LIMIT 0");
    db.prepare("SELECT project,campaign,visitor,quoted FROM campaign_sessions LIMIT 0");
    db.prepare("SELECT phase,ledger_start,ledger_end,signed,submitted_at,lease_until,lease_token,operation_key,observation,observed_at,confirmed_slot,accepted_at FROM transactions LIMIT 0");
    for(const table of ["projects","transactions","positions","credits"]){
      if(db.prepare("SELECT 1 FROM "+table+" WHERE network <> 'preprod'").get())throw new Error("Mixed networks");
      counts[table]=db.prepare("SELECT COUNT(*) AS n FROM "+table).get().n;
    }
    db.exec("PRAGMA journal_mode=DELETE; PRAGMA secure_delete=ON; DELETE FROM sessions; DELETE FROM challenges; DROP TABLE IF EXISTS exchange_accounts; VACUUM;");
    if(db.prepare("PRAGMA integrity_check").get().integrity_check!=="ok")throw new Error("Integrity check failed");
  }finally{db.close();}
  const contents=readFileSync(file);
  const digest=b=>createHash("sha256").update(b).digest("hex");
  console.log("Validated private Preprod snapshot",counts);
  if(process.argv[3]==="--initialize"){
    if(await get(path,{access:"private",useCache:false}))throw new Error("An existing snapshot is present. Import refused.");
    await put(path,gzipSync(contents),{access:"private",contentType:"application/octet-stream",addRandomSuffix:false,allowOverwrite:false});
    const result=await get(path,{access:"private",useCache:false});
    if(!result||result.statusCode!==200||digest(gunzipSync(Buffer.from(await new Response(result.stream).arrayBuffer())))!==digest(contents))
      throw new Error("Private snapshot readback failed.");
    console.log("Private store readback matched.");
  }
}finally{rmSync(dir,{recursive:true,force:true});}
