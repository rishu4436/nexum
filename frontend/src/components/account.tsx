"use client";
import Link from "next/link";
import {useEffect,useState} from "react";
import {ArrowUpRight,RefreshCw,Wallet,ScanLine} from "lucide-react";
import {QRCodeSVG} from "qrcode.react";
import {api,useApp,useData} from "./state";
import {formatAda,formatUnits,shortId,type Position} from "@/lib/domain";
import {assetSymbol} from "@/lib/markets";
import {formatToken} from "@/lib/token-units";
import {useTokenPrecisions} from "./token-decimals";
import {prepareSocialWallet,SOCIAL_WALLET,walletMessage} from "@/lib/wallet";
import {CopyAction} from "./campaign";
import {TokenLogo} from "./token-logo";
import {ErrorNotice,Explorer} from "./ui";

type Balance={assets:Record<string,string>|null;positions:Position[];activity:{hash:string;action:string;status:string}[];availability:string};
export function useMainnetBalance(address?:string):{assets?:Record<string,string>;error?:string}{
  const {host,wallet,revision}=useApp();
  const [result,setResult]=useState<{address:string;assets?:Record<string,string>;error?:string}>();
  useEffect(()=>{
    if(!host.mainnet||!wallet||wallet.address!==address)return;
    let active=true;
    wallet.getUtxos().then(utxos=>api<Record<string,string>>("exchange/balance",{address:wallet.address,network:wallet.network,utxos}))
      .then(assets=>{if(active)setResult({address:wallet.address,assets});},()=>{if(active)setResult({address:wallet.address,error:"Could not refresh wallet balances."});});
    return ()=>{active=false;};
  },[host.mainnet,wallet,address,revision]);
  return result && result.address===address && wallet?.address===address?result:{};
}
export function WalletDesk({close}:{close:()=>void}){
  const app=useApp(), wallet=app.wallet!;
  const [tab,setTab]=useState("Tokens");
  const [address,view]=useState(wallet.address);
  const [error,warn]=useState("");
  const account=app.accounts.find(a=>a.address===address&&a.network===app.network)??wallet;
  const data=useData<Balance>(app.launchesEnabled?"wallet/"+account.address:null,app.revision,"refresh-and-error");
  const mainnetAssets=useMainnetBalance(account.address);
  const assets=app.host.mainnet?mainnetAssets.assets:data.data?.assets;
  const active=account.address===wallet.address;
  const units=Object.entries(assets??{}).filter(([,v])=>v!=="0");
  const {decimals,loading}=useTokenPrecisions(units.map(([unit])=>unit),account.network);
  const [opening,setOpening]=useState(false);
  useEffect(()=>{view(wallet.address);},[wallet.address]);
  return <div className="stack wallet-desk">
    <div className="account-balance stack tight"><div className="row between wrap"><span className="row"><Wallet size={17}/>{account.label}</span><span className="network-tag">{account.network}</span></div>
      <strong>{assets?formatAda(assets.lovelace??"0"):data.loading?"Loading…":"Balance unavailable"}</strong>
      <div className="row between wrap"><code>{shortId(account.address,8)}</code><button className="copy-mini" aria-label="Refresh wallet" onClick={app.refresh}><RefreshCw size={15}/></button></div>
    </div>
    {app.accounts.length>1&&<label className="field">View account<select value={account.address} onChange={e=>{view(e.target.value);setTab("Tokens");}}>
      {app.accounts.map(a=><option key={a.address} value={a.address}>{a.label} · {shortId(a.address,4)} {a.address===wallet.address?"· Active":"· View only"}</option>)}</select></label>}
    {!active&&<p className="notice">Viewing a previously connected address. Only {shortId(wallet.address,5)} can sign. Switch wallets to change signer.</p>}
    <div className="segmented">{(app.launchesEnabled?["Tokens","Activity","Positions","Receive"]:["Tokens","Receive"]).map(t=><button key={t} aria-pressed={t===tab} onClick={()=>setTab(t)}>{t}</button>)}</div>
    <ErrorNotice message={error||data.error||mainnetAssets.error||""}/>
    {tab==="Receive"?<div className="stack receive-box"><QRCodeSVG size={144} value={account.address} marginSize={3} title="Receive address QR"/><code className="break">{account.address}</code><CopyAction label="Copy receive address" value={account.address}/>
      {account.network==="preprod"&&<a className="text-link" href="https://docs.cardano.org/cardano-testnets/tools/faucet" rel="noreferrer" target="_blank">Get Preprod test ADA ↗</a>}
    </div>:!app.host.mainnet&&!app.launchesEnabled?<p className="notice">{app.launchesNotice}</p>:<div className="wallet-list stack tight">
      {tab==="Tokens"&&(units.length?units.map(([unit,value])=><div key={unit} className="wallet-line"><TokenLogo asset={unit} size={30}/><span>{unit==="lovelace"?"Cardano":assetSymbol(unit)}<small>{unit==="lovelace"?"ADA":shortId(unit,5)}</small></span><b>{unit==="lovelace"?formatAda(value):loading?"…":formatToken(value,decimals[unit])+(decimals[unit]===null?" raw units":"")}</b></div>):<p>{data.loading?"Reading balances…":assets?"No tokens at this address.":"Refresh to check this address."}</p>)}
      {tab==="Activity"&&(data.data?.activity?.length?data.data.activity.map(a=><div className="position row between wrap" key={a.hash}><div><strong>{a.action}</strong><small>{a.status}</small></div><Explorer tx={a.hash} network={account.network}/></div>):<p>{data.loading?"Reading transactions…":"No NEXUM activity available."}</p>)}
      {tab==="Positions"&&(data.data?.positions?.length?data.data.positions.map(p=><div className="position row between" key={p.receipt}><span>{shortId(p.receipt,6)}<small>{p.status}</small></span><b>{formatAda(p.principal)}</b></div>):<p>{data.loading?"Checking positions…":"No protected positions found."}</p>)}
    </div>}
    <div className="row wrap"><button className="button secondary" onClick={()=>setTab("Receive")}><ScanLine size={16}/> Receive</button>
    <Link className="button secondary" href="/portfolio" onClick={close}>Portfolio <ArrowUpRight size={15}/></Link><Link href="/rewards" className="text-link" onClick={close}>Rewards ↗</Link></div>
    {active&&wallet.id===SOCIAL_WALLET&&<><button className="button primary" disabled={opening} onClick={async()=>{
      setOpening(true);warn("");
      try{const sdk=await prepareSocialWallet(undefined,app.network);const widget=await sdk.getWidgetApi();await wallet.validate();widget.showWidget("opened");close();}
      catch(e){warn(walletMessage(e));}finally{setOpening(false);}
    }}>Open embedded NuFi wallet</button><small>Disconnect also requests sign-out from NuFi.</small></>}
    <div className="row wrap"><button className="button secondary" onClick={()=>void app.disconnect(true)}>Switch wallet</button>
    <button className="text-link" onClick={async()=>{await app.disconnect();close();}}>Disconnect wallet</button></div>
  </div>;
}

export function DemoWalletDesk({close}:{close:()=>void}){
  const app=useApp(), demo=app.demo!;
  const [tab,select]=useState("Tokens");
  const tokens=Object.entries(demo.tokens).filter(([,value])=>value!=="0");
  return <div className="stack wallet-desk">
    <div className="account-balance stack tight">
      <span className="row"><Wallet size={17}/> Virtual balance</span>
      <strong>{formatAda(demo.balance)}</strong>
      <small>Simulation only · No deposits or signatures</small>
    </div>
    <div className="segmented">{["Tokens","Positions"].map(name=>
      <button key={name} aria-pressed={tab===name} onClick={()=>select(name)}>{name}</button>)}</div>
    <div className="wallet-list stack tight">
      {tab==="Tokens"?<>
        <div className="wallet-line"><TokenLogo asset="lovelace" size={30}/><span>Cardano</span><b>{formatAda(demo.balance)}</b></div>
        {tokens.map(([asset,value])=><div className="wallet-line" key={asset}>
          <TokenLogo asset={asset} size={30}/><span>{asset}</span><b>{formatUnits(value)} units</b></div>)}
      </>:demo.positions.length?[...demo.positions].reverse().map(position=>
        <div className="wallet-line" key={position.receipt}><TokenLogo asset={position.launchId} size={30}/>
          <span>{app.launches.find(item=>item.id===position.launchId)?.name}<small>{position.status}</small></span>
          <b>{formatAda(position.principal)}</b></div>):<p>No simulated positions yet.</p>}
    </div>
    <div className="row wrap"><Link className="button primary" href="/trade" onClick={close}>Swap</Link>
      <Link className="button secondary" href="/portfolio" onClick={close}>Portfolio <ArrowUpRight size={15}/></Link>
    </div>
  </div>;
}
