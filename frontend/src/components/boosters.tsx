"use client";

import Link from "next/link";
import {useRouter} from "next/navigation";
import {useCallback,useEffect,useState,type FormEvent} from "react";
import {ArrowRight,CheckCircle2,ChevronLeft,Clock3,Gift,LockKeyhole,Users} from "lucide-react";
import {BOOST_FEE,budget,nextUtcDay,phase,phaseError,phaseTerms,schedule,RESERVE,MAX_WALLETS,type Detail,type Rules,type Review,type Summary} from "@/lib/booster";
import {sample,advance,demoView,type DemoBoost} from "@/lib/booster-demo";
import {assetSymbol} from "@/lib/markets";
import {displayUnits,MIN,unitPattern} from "@/lib/swap";
import {formatToken,parseToken} from "@/lib/token-units";
import {walletMessage,type WalletSession} from "@/lib/wallet";
import {useTokenDecimals} from "./token-decimals";
import {useApp} from "./state";
import {Modal,Explorer,ErrorNotice} from "./ui";
import {TokenLogo} from "./token-logo";
import "./boosters.css";

type Directory={network:string;campaigns:Summary[];enabled:boolean;fee:string};
type Props={id?:string;onConnect:()=>void};
type Draft=Pick<Rules,"title"|"asset"|"decimals"|"budgets"|"x"|"alpha"|"days"|"start"|"buys"|"dollars"|"days2"|"buys2"|"dollars2"|"separateDays"|"separateDays2">;
const token=(r:Rules)=>r.asset==="demo-arc"?"ARC":assetSymbol(r.asset);
const units=(r:Rules,amount:string|bigint)=>formatToken(amount,r.decimals)+" "+token(r)+(r.decimals===null?" (raw units)":"");
const time=(date:number)=>new Date(date).toISOString().slice(0,16).replace("T"," ")+" UTC";
const ada=(r:Rules)=>r.network==="preprod"?"tADA":r.network==="demo"?"practice ADA":"ADA";
async function api<T>(input?:unknown,path=""):Promise<T>{
  const res=await fetch("/boost-api"+path,{cache:"no-store",...(input?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(input)}:{})});
  const data=await res.json().catch(()=>{throw new Error("Booster is temporarily unavailable.");});
  if(!res.ok)throw new Error(data.error||"Refresh this campaign and try again.");
  return data;
}
function requirements(r:Rules,i:0|1){
  const {days,buys,dollars,separateDays}=phaseTerms(r,i);
  return days+(days===1?" day":" days")+" · "+buys+(buys===1?" purchase":" purchases")+" of at least $"+dollars+
    (buys===1?"":" each")+(separateDays&&buys>1?" on separate UTC days":"");
}
function RulesCard({rules:r}:{rules:Rules}){
  const {split,end,unlock,expiry}=schedule(r);
  return <div className="boost-rules stack">
    <div className="boost-title"><TokenLogo asset={r.asset} size={44}/><div><small>{r.network} · {token(r)}</small><h2>{r.title}</h2></div></div>
    <div className="boost-total"><small>Reward pool</small><strong>{units(r,budget(r))}</strong></div>
    <div className="boost-line"><span>Entry</span><b>{r.alpha?r.alpha+" Alpha Points":"Open to all wallets"}</b></div>
    {([0,1] as const).map(i=><div key={i}>
      <div className="boost-line"><span>Phase {i+1}</span><b>{units(r,r.budgets[i])}</b></div>
      <p>{requirements(r,i)}</p>
      <small>{time(i?split:r.start)} – {time(i?end:split)}</small>
    </div>)}
    <div><small>Claim window</small><p>{time(unlock)} – {time(expiry)}</p></div>
    <small>Each phase splits its budget equally among qualifying wallets. Round down to whole base units. Unused and unclaimed tokens return to the sponsor.</small>
  </div>;
}
function DirectoryPage({data,demo}:{data?:Directory;demo:boolean}){
  const [filter,setFilter]=useState("All");
  const [now,setNow]=useState(0);
  useEffect(()=>{setNow(Date.now());},[]);
  const list=data?.campaigns??[];
  const visible=list.filter(({rules:r})=>filter==="All"||phase(r,now)===filter);
  return <>
    <div className="boost-head"><div><small>PROJECT REWARDS</small><h1>Booster</h1><p>Join a campaign, complete its purchases and claim project tokens.</p></div>
      <Link className="button primary" href="/boosters/new">Create campaign <ArrowRight size={16}/></Link></div>
    <div className="boost-tabs">{["All","Upcoming","Phase 1","Phase 2","Claims","Ended"].map(f=>
      <button key={f} aria-pressed={filter===f} onClick={()=>setFilter(f)}>{f}</button>)}</div>
    <section className="boost-grid">{visible.map(({rules:r})=>
      <Link className="panel stack boost-tile" key={r.id} href={"/boosters/"+r.id}>
        <div className="boost-line"><TokenLogo asset={r.asset} size={40}/><b>{phase(r,now)}</b></div>
        <h2>{r.title}</h2><div className="boost-total"><small>Reward pool</small><strong>{units(r,budget(r))}</strong></div>
        <div className="boost-line"><span>{r.alpha?r.alpha+" Alpha":"Open entry"}</span><span>{phaseTerms(r,0).days+phaseTerms(r,1).days} days</span></div>
        <span>See tasks →</span></Link>)}</section>
    {data&&!visible.length&&<section className="panel boost-empty"><Gift size={29}/><h2>{list.length?"No campaigns in this phase":"No funded campaigns yet"}</h2>
      <p>{demo?"Use the practice campaign to walk through both phases.":data.enabled?"Be the first to sponsor a verified purchase campaign.":"New funding is currently closed on this network."}</p></section>}
    <section className="panel boost-head"><div><small>PRACTICE · NO REAL FUNDS</small><h2>Try a two-week campaign</h2><p>Simulate both purchases and a claim in a few clicks.</p></div>
      <Link className="button secondary" href="/boosters/preview">Try Booster</Link></section>
  </>;
}
function Composer({data,busy,review,demo,onDemo}:{data?:Directory;busy:boolean;review:(draft:Draft)=>void;demo:boolean;onDemo:(draft:Draft)=>void}){
  const app=useApp(),[asset,setAsset]=useState(demo?"demo-arc":app.network==="preprod"?MIN:"");
  const [error,setError]=useState("");
  const [first,setFirst]=useState(demo?"4000":""),[second,setSecond]=useState(demo?"6000":"");
  const [start,setStart]=useState("");
  useEffect(()=>setStart(new Date(Date.now()+3600000).toISOString().slice(0,16)),[]);
  const {decimals,loading}=useTokenDecimals(asset,demo?"demo":app.network);
  useEffect(()=>{if(!demo){setFirst("");setSecond("");}},[asset,decimals,demo]);
  const symbol=demo?"ARC":unitPattern.test(asset)?assetSymbol(asset):"tokens";
  const coin=app.network==="preprod"?"tADA":"ADA";
  function prepare(e:FormEvent<HTMLFormElement>){
    e.preventDefault();setError("");
    const f=new FormData(e.currentTarget);
    const number=(name:string)=>Number(f.get(name));
    const a=parseToken(first,decimals),b=parseToken(second,decimals);
    if(!a||!b)return setError("Enter a positive budget for each phase using the displayed token precision.");
    const draft:Draft={title:String(f.get("title")).trim(),asset,decimals,budgets:[String(a),String(b)],
      start:demo?Date.now()-60000:Date.parse(start+"Z"),days:number("days"),alpha:number("alpha"),buys:number("buys"),
      dollars:number("dollars"),days2:number("days2"),buys2:number("buys2"),dollars2:number("dollars2"),
      separateDays:f.has("separateDays"),separateDays2:f.has("separateDays2"),
      x:String(f.get("x")||"").trim().replace(/^@/,"")||undefined};
    const issue=phaseError(draft);
    if(issue)return setError(issue);
    if(demo)onDemo(draft);
    else review(draft);
  }
  return <>
    <div><small>FOUNDER STUDIO</small><h1>Create a campaign</h1><p>Fund two phases with the same token your community will buy.</p></div>
    <form className="boost-layout" onSubmit={prepare}>
      <div className="stack">
        <section className="panel stack"><h2>Project</h2>
          <label>Campaign name<input name="title" required minLength={3} maxLength={62} placeholder="Project name and season"/></label>
          <label>Token asset ID<input required readOnly={demo} value={asset} onChange={e=>setAsset(e.target.value.trim().toLowerCase())} placeholder="Policy ID + hex asset name"/></label>
          <small>{loading?"Looking up precision…":symbol+" · "+(decimals===null?"Precision unknown. Enter raw integer units.":decimals+" decimals")}</small>
          <label>X handle · optional<input name="x" placeholder="@project" pattern="@?[A-Za-z0-9_]{1,15}"/></label>
          <small>Shown as an optional link. No points or rewards for social interactions.</small>
        </section>
        <section className="panel stack"><h2>Entry and tasks</h2>
          {!demo&&<label>Start time · UTC<input required type="datetime-local" value={start} onChange={e=>setStart(e.target.value)}/><small>Allow 10 minutes to 30 days for funding.</small></label>}
          <label>Alpha Points to join<input type="number" name="alpha" min={0} max={100} defaultValue={0} required/></label>
          {["","2"].map((suffix,i)=>{
            const label="Phase "+(i+1);
            return <fieldset key={label} className="boost-task">
              <legend>{label}</legend>
              <div className="boost-fields">
                <label>Days<input aria-label={label+" days"} type="number" name={"days"+suffix} min={1} max={14} defaultValue={7} required/></label>
                <label>Purchases<input aria-label={label+" purchases"} type="number" name={"buys"+suffix} min={1} max={3} defaultValue={1} required/></label>
              </div>
              <label>Minimum USD per purchase<input aria-label={label+" minimum USD per purchase"} type="number" name={"dollars"+suffix} min={1} max={10000} defaultValue={2} required/></label>
              <label className="boost-check"><input aria-label={label+" separate UTC days"} type="checkbox" name={"separateDays"+suffix}/>Require purchases on separate UTC days</label>
            </fieldset>;
          })}
          <small>Up to {MAX_WALLETS} wallets. Entry checks the last 15 UTC days without spending points. Phase 2 requires phase 1 completion.</small>
        </section>
      </div>
      <section className="panel stack boost-aside">
        <h2>Reward budget</h2>
        <label>Phase 1 · {symbol}<input required inputMode="decimal" value={first} onChange={e=>setFirst(e.target.value)}/></label>
        <label>Phase 2 · {symbol}<input required inputMode="decimal" value={second} onChange={e=>setSecond(e.target.value)}/></label>
        <div className="boost-line"><span>Fixed campaign fee</span><b>{demo?"Free practice":displayUnits(data?.fee??BOOST_FEE)+" "+coin}</b></div>
        {!demo&&<div className="boost-line"><span>Refundable reserve</span><b>{displayUnits(RESERVE)} {coin}</b></div>}
        <small>{!demo&&"The sponsor pays the campaign fee once at funding. "}NEXUM takes 0% of the reward pool. Allow one day for reconciliation, then 30 days for claims.</small>
        {!demo&&<small>Funding locks both budgets. The NEXUM signer controls the vault until expiry. The sponsor can then recover the remainder.</small>}
        <ErrorNotice message={error}/>
        {!demo&&data&&!data.enabled&&<p role="status">Funding is closed on this network. You can still plan your campaign here.</p>}
        <button className="button primary" disabled={busy||loading||(!demo&&(!data?.enabled||!unitPattern.test(asset)))}>{demo?"Start practice campaign":!app.wallet?"Connect wallet":"Review funding"}</button>
        {!demo&&<Link className="button secondary" href="/boosters/preview">Preview a sample campaign</Link>}
      </section>
    </form></>;
}
type Action="join"|"buy"|"nextDay"|"advance"|"claim"|"recover"|"sync"|"retry"|"reset"|"customize";
function Campaign({data:d,busy,act,address}:{data:Detail;busy:boolean;act:(a:Action)=>void;address?:string}){
  const r=d.rules,preview=r.network==="demo",p=d.mine,{split,end,unlock,expiry}=schedule(r);
  const canJoin=d.now>=r.start&&d.now<split,canClaim=d.now>=unlock&&d.now<expiry;
  const due=BigInt(d.award), sponsor=address===r.owner;
  const [copied,copy]=useState(false);
  return <>
    <div className="boost-head"><h1>{preview?"Practice campaign":"Campaign details"}</h1><div className="row wrap">
      {!preview&&<button className="button secondary" onClick={()=>navigator.clipboard.writeText(location.href).then(()=>copy(true),()=>copy(false))}>{copied?"Link copied":"Copy campaign link"}</button>}
      <span className="boost-state">{phase(r,d.now)}</span></div></div>
    {preview&&<div className="notice boost-head"><span>Simulation · Purchases and rewards here have no cash value.</span><button className="button secondary" onClick={()=>act("customize")}>Customize practice</button><button className="button secondary" onClick={()=>act("reset")}>Reset practice</button></div>}
    <div className="boost-layout">
      <div className="stack">
        {d.pending&&<section className="panel stack" role="status">
          <h2>Confirming {d.pending.kind}</h2><Explorer tx={d.pending.hash} network={r.network}/>
          <p>The vault is processing one transaction. Refreshing will keep the same payment.</p>
          <button disabled={busy} className="button secondary" onClick={()=>act("retry")}>Retry original transaction</button></section>}
        {!d.pending&&!d.funding&&<div className="notice">This funding transaction expired. Start a new campaign to retry.</div>}
        <section className="panel stack"><div className="boost-head"><h2>Your tasks</h2>
          {p?<span className="boost-state">Joined · {p.alpha} Alpha at entry</span>:<span>{r.alpha} Alpha required</span>}</div>
          <p>{preview?"Practice date · "+time(d.now):"Use a direct NEXUM swap after joining. External trades don’t count."} Complete phase 1 to qualify for phase 2.</p>
          {([0,1] as const).map(i=>{
            const {buys,separateDays}=phaseTerms(r,i);
            const done=p?.proofs[i].length??0,valid=!i||p?.proofs[0].length===phaseTerms(r,0).buys;
            const active=i?d.now>=split&&d.now<end:canJoin;
            const next=nextUtcDay(d.now),hasDay=next<(i?end:split);
            const usedToday=separateDays&&p?.proofs[i].some(proof=>nextUtcDay(proof.time)===next);
            return <div className="boost-task" key={i}>
              <div className="boost-line"><h3>{i?"2 · Return and buy again":"1 · Make your first purchase"}</h3>
                {done===buys?<CheckCircle2 aria-label="Verified" size={20}/>:valid?<Clock3 size={18}/>:<LockKeyhole size={18}/>}</div>
              <b>{requirements(r,i)}</b>
              <p>{units(r,r.budgets[i])} shared · {d.counts[i]} qualified</p>
              <small>{time(i?split:r.start)} – {time(i?end:split)}</small>
              <progress value={done} max={buys} aria-label={"Phase "+(i+1)+" purchases"}/>
              <div className="boost-line"><b>{done} / {buys} verified</b>
                {p&&active&&valid&&done<buys&&(usedToday?
                  !hasDay?<small>No further UTC day remains in this phase.</small>:
                  preview?<button className="button secondary" onClick={()=>act("nextDay")}>Next UTC day</button>:
                  <small>Next purchase from {time(next)}</small>:
                  preview?<button className="button primary" onClick={()=>act("buy")}>Simulate purchase</button>:
                  <Link className="button primary" href={"/trade?asset="+r.asset+"&booster="+r.id}>Buy {token(r)} <ArrowRight size={15}/></Link>)}</div>
              {!preview&&p?.proofs[i].map(v=><Explorer key={v.order} tx={v.batch} network={r.network}/>)}
            </div>;
          })}
          {canJoin&&!p&&!!d.funding&&<button className="button primary" disabled={busy||d.joined>=MAX_WALLETS} onClick={()=>act("join")}>{address||preview?"Join campaign":"Connect wallet to join"}</button>}
          {!canJoin&&!p&&address&&d.now>=split&&<p>Enrollment closed when phase 1 ended.</p>}
          {!preview&&!address&&!canJoin&&<button className="button secondary" onClick={()=>act("join")}>Connect to check eligibility</button>}
          {preview&&d.now<unlock&&p&&<button className="button secondary" onClick={()=>act("advance")}>{canJoin?"Advance to phase 2":"Advance to claims"}</button>}
          {!preview&&p&&d.now<unlock&&<button className="button secondary" disabled={busy} onClick={()=>act("sync")}>Verify purchases</button>}
          {!preview&&<small>Allow three confirmations and historical price verification. Check your purchases within 24 hours of phase 2 ending. Orders still pending or unpriced at the final check are excluded. Each payment key can earn once per phase.</small>}
          {r.x&&<a className="source" href={"https://x.com/"+r.x} target="_blank" rel="noopener noreferrer">Visit @{r.x} on X · Optional, no reward ↗</a>}
        </section>
        <section className="panel stack"><div className="boost-line"><h2>{p?.paid?"Reward claimed":d.finalized?"Your reward":"Estimated reward"}</h2><Gift size={21}/></div>
          <strong className="boost-number">{units(r,d.award)}</strong>
          {p?.paid?<div role="status">{preview?"Added to your practice balance":<>Confirmed · <Explorer network={r.network} tx={p.paid}/></>}</div>:
          canClaim&&d.finalized&&due>0n?<button className="button primary" disabled={busy||!!d.pending} onClick={()=>act("claim")}>Claim reward</button>:
          canClaim&&!d.finalized?<><p>Reviewing verified purchases · {d.checked} / {d.joined} wallets</p>
            <button className="button secondary" disabled={busy} onClick={()=>act("sync")}>Reconcile rewards</button></>:
          <small>{d.now>=expiry?"Claims closed.":d.now<unlock?"Estimates may change until all eligible wallets are counted.":"No unclaimed rewards for this wallet."}</small>}
        </section>
      </div>
      <div className="stack boost-aside">
        <section className="panel stack"><RulesCard rules={r}/>
          <div className="boost-line"><span><Users size={14}/> Joined</span><strong>{d.joined} / {MAX_WALLETS}</strong></div>
          <div className="boost-line"><span>Repeat purchase rate</span><strong>{d.counts[0]?Math.round(d.counts[1]*100/d.counts[0])+"%":"—"}</strong></div>
          <div className="boost-line"><span>Claims paid</span><strong>{d.paid}</strong></div>
        </section>
        {!preview&&<section className="panel stack boost-evidence">
          <h3>Campaign record</h3><small>Full asset ID</small><code>{r.asset}</code><small>Community sponsor</small><code>{r.owner}</code>
          <small>Rules digest</small><code>{r.id}</code>
          {d.funding&&<div className="boost-line"><span>Funding</span><Explorer tx={d.funding} network={r.network}/></div>}
          <p>Vault balance · {units(r,d.remaining)}</p>
          <small>The NEXUM signer controls the vault until expiry. A funded campaign does not establish issuer endorsement.</small>
          <a className="source" href={"/boost-api?id="+r.id+"&recovery=1"} target="_blank" rel="noopener noreferrer">Vault script and refund slot ↗</a>
          {d.recovered&&<Explorer network={r.network} tx={d.recovered}/>}
          {sponsor&&d.now>=expiry&&BigInt(d.remaining)>0n&&<button className="button primary" disabled={busy||!!d.pending} onClick={()=>act("recover")}>Recover unused rewards</button>}
        </section>}
      </div>
    </div></>;
}
function Approval({review:v,busy,approve,close}:{review:Review;busy:boolean;approve:()=>void;close:()=>void}){
  const r=v.rules,fund=v.action==="fund";
  return <Modal title={fund?"Review funding":v.action==="claim"?"Claim reward":"Recover rewards"} onClose={close}>
    <div className="stack boost-evidence">{fund&&<RulesCard rules={r}/>}
      <small>{r.network} · Asset ID</small><code>{r.asset}</code>
      <div className="boost-line"><span>{fund?"Lock":"Receive"}</span><b>{units(r,v.amount)}</b></div>
      <small>{fund?"Reward vault":"Recipient"}</small><code>{v.recipient}</code>
      {fund&&<><div className="boost-line"><span>One-time campaign fee</span><b>{displayUnits(r.fee)} {ada(r)}</b></div>
        <code>{r.treasury}</code><p>Refundable reserve · {displayUnits(RESERVE)} {ada(r)}</p>
        <a className="source" download={"booster-"+r.id+".json"} href={"data:application/json;charset=utf-8,"+encodeURIComponent(JSON.stringify({rules:r,nativeScript:v.nativeScript,transaction:v.hash},null,2))}>Save recovery script and campaign ID</a>
        <small>NEXUM takes 0% of the reward pool. Terms are final. The NEXUM signing service controls distribution until expiry. The sponsor can then recover unused tokens.</small></>}
      {v.action==="claim"&&<small>2 {ada(r)} go to your own address with the tokens. This amount stays in your wallet.</small>}
      <div className="boost-line"><span>Network fee</span><b>{displayUnits(v.networkFee)} {ada(r)}</b></div>
      {fund&&<div className="boost-line"><span>Total including reserve and network fee</span><b>{displayUnits(BigInt(r.fee)+BigInt(RESERVE)+BigInt(v.networkFee))} {ada(r)}</b></div>}
      <small>Transaction hash</small><code>{v.hash}</code>
      <button disabled={busy} className="button primary" onClick={approve}>{busy?"Waiting for wallet…":"Sign in wallet"}</button>
      <button disabled={busy} className="button secondary" onClick={close}>Cancel</button>
    </div>
  </Modal>;
}
export function Boosters({id,onConnect}:Props){
  const app=useApp(),router=useRouter(),wallet=app.wallet;
  const [directory,setDirectory]=useState<Directory>();
  const [detail,setDetail]=useState<Detail>();
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  const [revision,refresh]=useState(0);
  const [approval,setApproval]=useState<{review:Review;wallet:WalletSession}>();
  const [local,setLocal]=useState<DemoBoost>();
  const [composing,setComposing]=useState(false);
  const preview=id==="preview",demo=!!app.demo,practice=demo?app.demo?.booster??local:local;
  const updateDemo=(state:DemoBoost)=>{
    setLocal(state);
    if(app.demo)savePracticeBalance(state);
  };
  function savePracticeBalance(state:DemoBoost){
    if(!app.demo)return;
    const previous=app.demo.booster?.credited??"0";
    const credit=BigInt(state.credited)-BigInt(previous);
    const tokens={...app.demo.tokens};
    if(credit>0n)tokens.ARC=String(BigInt(tokens.ARC??"0")+credit);
    app.setDemo({...app.demo,tokens,booster:state});
  }
  const address=wallet?.address;
  const recoveryKey="nexum.booster.funding.v1."+app.network;
  const [pendingId,setPendingId]=useState("");
  useEffect(()=>{
    try{
      const saved=localStorage.getItem(recoveryKey)??"";
      if(detail?.funding && saved===detail.rules.id){localStorage.removeItem(recoveryKey);setPendingId("");}
      else setPendingId(/^[a-f0-9]{64}$/.test(saved)?saved:"");
    }catch{/* A funding review requires a saved recovery ID before signing. */}
  },[recoveryKey,detail]);
  const endpoint="?id="+encodeURIComponent(id??"")+(address?"&address="+encodeURIComponent(address):"");
  const check=useCallback(()=>refresh(n=>n+1),[]);
  useEffect(()=>{
    let current=true;
    if(preview){setLocal(s=>s??sample(Date.now()));return;}
    if(demo){
      setDirectory({network:"demo",campaigns:[],fee:"0",enabled:true});
      return;
    }
    if(!id||id==="new"){
      api<Directory>().then(d=>{if(current)setDirectory(d);},e=>{if(current)setError(e.message);});
    }else{
      api<Detail>(undefined,endpoint).then(d=>{
        if(current)setDetail(d);
      },e=>{if(current)setError(e.message);});
    }
    return ()=>{current=false;};
  },[id,preview,demo,endpoint,revision,app.network]);
  useEffect(()=>{setDetail(undefined);setApproval(undefined);setError("");},[address,app.network,demo]);
  useEffect(()=>{
    if(!detail||preview)return;
    const timer=setInterval(()=>{if(!document.hidden)check();},detail.pending?12000:60000);
    return ()=>clearInterval(timer);
  },[detail,preview,check]);
  useEffect(()=>{
    if(!detail?.funding||preview||detail.finalized||detail.pending)return;
    const {unlock,expiry}=schedule(detail.rules);
    if(detail.now>=expiry || (detail.now<unlock&&!detail.mine))return;
    let canceled=false;
    const timer=setTimeout(async()=>{
      try{
        const next=await api<Detail>({action:"sync",id,address});
        if(!canceled)setDetail(next);
      }catch(e){if(!canceled)setError(e instanceof Error?e.message:"Refresh to retry verification.");}
    },detail.now>=unlock?2500:20000);
    return ()=>{canceled=true;clearTimeout(timer);};
  },[address,detail,id,preview]);
  async function run(fn:()=>Promise<void>){
    if(busy)return;
    setBusy(true);setError("");
    try{await fn();}catch(e){setError(e instanceof Error?e.message:walletMessage(e));}
    finally{setBusy(false);}
  }
  async function prepare(action:"fund"|"claim"|"recover",draft?:Draft){
    if(!wallet)return onConnect();
    await run(async()=>{
      await wallet.validate();
      const review=await api<Review>({action,draft,id,wallet:{address,network:wallet.network,utxos:await wallet.getUtxos()}});
      if(review.action!==action||review.rules.network!==wallet.network||
        (action==="fund"?(review.rules.owner!==address||review.rules.fee!==BOOST_FEE||!draft||
          Object.entries(draft).some(([key,value])=>JSON.stringify(review.rules[key as keyof Draft])!==JSON.stringify(value))):review.rules.id!==id||review.recipient!==address))
        throw new Error("Refresh the campaign and review the payment again.");
      setApproval({review,wallet});
    });
  }
  async function submit(){
    if(!approval||approval.wallet!==wallet)return;
    const v=approval.review;
    await run(async()=>{
      try{
        if(Date.now()>=v.expires)throw new Error("Review expired. Request a fresh transaction.");
        if(v.action==="fund"){
          try{localStorage.setItem(recoveryKey,v.rules.id);setPendingId(v.rules.id);}
          catch{throw new Error("Enable local storage so you can recover the funding transaction.");}
        }
        const witnesses=await wallet.signTx(v.cbor).catch(e=>{
          if(v.action==="fund"){localStorage.removeItem(recoveryKey);setPendingId("");}
          throw e;
        });
        const result=await api<{id:string;hash:string}>({action:"submit",receipt:v.receipt,witnesses});
        if(result.hash!==v.hash||result.id!==v.rules.id)throw new Error("Check the transaction in the explorer.");
        if(v.action==="fund")router.push("/boosters/"+result.id);
        else check();
      }finally{setApproval(undefined);}
    });
  }
  function act(action:Action){
    if(preview&&practice){
      if(action==="customize")setComposing(true);
      else if(action==="reset")updateDemo(sample(Date.now()));
      else if(action==="join"||action==="buy"||action==="nextDay"||action==="advance"||action==="claim")updateDemo(advance(practice,action));
      return;
    }
    if(action==="claim"||action==="recover"){void prepare(action);return;}
    if(action==="join"&&!wallet)return onConnect();
    void run(async()=>{
      if(action==="join"&&wallet){
        const challenge=await api<{message:string;receipt:string}>({action:"challenge",id,address});
        const proof=await wallet.signData(challenge.message);
        await api({action:"join",id,receipt:challenge.receipt,...proof});
      }else if(action==="sync"||action==="retry"){
        await api({action,id,address});
      }
      check();
    });
  }
  const current=preview&&practice?demoView(practice):detail;
  return <div className="booster stack">
    {id&&<Link className="boost-back" href="/boosters"><ChevronLeft size={16}/> All campaigns</Link>}
    {pendingId&&pendingId!==id&&!preview&&!demo&&<div className="notice boost-head">Funding in progress
      <Link href={"/boosters/"+pendingId}>Resume confirmation →</Link>
    </div>}
    {error&&<div role="alert" className="notice boost-head">{error}<button onClick={()=>{setError("");check();}}>Refresh</button></div>}
    {busy&&!approval&&<div role="status" className="notice">Checking your campaign…</div>}
    {!id?<DirectoryPage data={directory} demo={demo}/>:id==="new"?
      <Composer key={demo?"practice":app.network} data={directory} demo={demo} busy={busy} review={d=>void prepare("fund",d)}
        onDemo={draft=>{updateDemo(sample(Date.now(),draft));router.push("/boosters/preview");}}/>:
      preview&&composing?<><button className="button secondary" onClick={()=>setComposing(false)}>Back to practice</button>
        <Composer demo busy={false} review={()=>{}} onDemo={draft=>{updateDemo(sample(Date.now(),draft));setComposing(false);}}/></>:
      current?<Campaign data={current} busy={busy} address={address} act={act}/>:demo&&!preview?
      <p>Leave simulation to view a funded campaign.</p>:!error&&<p role="status">Loading campaign…</p>}
    {approval&&wallet===approval.wallet&&<Approval review={approval.review} busy={busy} approve={()=>void submit()} close={()=>{if(!busy)setApproval(undefined);}}/>}
  </div>;
}
