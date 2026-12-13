import "server-only";
import { bech32 } from "@scure/base";
import { feeFor, SETTLEMENT_MIN } from "../alpha";
import type { Ledger } from "./alpha-ledger";
import { HttpError } from "./http";

export type CreatorSplit = { address:string; gross:string; share:string };

// Only canonical key-payment addresses on the selected network. Stake credentials
// are not identity: changing the stake key cannot bypass a self-referral check.
function paymentKey(address:string,mainnet:boolean) {
  const decoded=bech32.decode(address as `${string}1${string}`,120);
  const bytes=bech32.fromWords(decoded.words);
  const kind=bytes[0]>>4;
  if (address!==address.toLowerCase() || decoded.prefix!==(mainnet?"addr":"addr_test") ||
      (bytes[0]&15)!==(mainnet?1:0) ||
      !((kind===0 || kind===2) && bytes.length===57 || kind===6 && bytes.length===29)) throw Error();
  return Buffer.from(bytes.slice(1,29)).toString("hex");
}

export function creatorFor(address:string|undefined,owner:string,treasury:string) {
  if(address===undefined)return;
  try {
    const mainnet=owner.startsWith("addr1");
    const creator=paymentKey(address,mainnet);
    const buyer=paymentKey(owner,mainnet), platform=paymentKey(treasury,mainnet);
    if(creator!==buyer && creator!==platform && buyer!==platform)return address;
  } catch {
    throw new HttpError(400,"Invalid creator wallet for this network. Open Trade without the creator link.");
  }
}

// The buyer signs one transaction with both outputs. Keeping each pair together
// avoids dust payments, a separate custodial signer and rounding on each fill.
export function feePlan(state:Ledger) {
  const groups=new Map<string,bigint>();
  let ordinary=0n;
  for(const fill of Object.values(state.fills)){
    const fee=feeFor(BigInt(fill.ada));
    if(fill.creator)groups.set(fill.creator,(groups.get(fill.creator)??0n)+fee);
    else ordinary+=fee;
  }
  for(const [hash,amount] of Object.entries(state.payments)){
    const split=state.splits?.[hash];
    const gross=BigInt(split?.gross??0);
    if(split)groups.set(split.address,(groups.get(split.address)??0n)-gross);
    ordinary-=BigInt(amount)-gross;
  }
  let address="",largest=0n;
  if(ordinary<0n)throw new HttpError(409,"Check the platform fee statement.");
  for(const [candidate,total] of groups){
    if(total<0n)throw new HttpError(409,"Check the creator fee statement.");
    if(total>=SETTLEMENT_MIN && (total>largest || total===largest && candidate<address)){
      address=candidate; largest=total;
    }
  }
  const split=address?{address,gross:String(largest),share:String(largest/2n)}:undefined;
  return {amount:ordinary+largest,split,groups};
}

// Bound the number of sub-threshold balances a trader can leave open.
export function checkCreatorCapacity(state:Ledger,address?:string){
  if(!address)return;
  const active=new Set([...feePlan(state).groups].filter(([,v])=>v>0n).map(([k])=>k));
  for(const p of Object.values(state.pending))if(p.creator)active.add(p.creator);
  if(active.size>=4 && !active.has(address))throw new HttpError(409,"Four creator balances are open. Remove this creator link or use an existing one.");
}
