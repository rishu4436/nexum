import type { DemoState } from "./demo";
import { simulatedMarkets } from "./markets";
import { BATCH_FEE, calculate, DEPOSIT, type Swap } from "./swap";

export const DEMO_NETWORK_FEE=200000n;
export function simulateOrder(state:DemoState,order:Swap,time:number){
  const market=simulatedMarkets(state).find(m=>m.asset===order.asset);
  if (!market?.pool || market.pool.ref!==order.pool) throw new Error("Demo pool changed. Refresh the quote.");
  const {pool,symbol}=market;
  const amount=BigInt(order.amount), ada=order.from==="tADA";
  const quote=calculate(pool,order.from,amount,order.slippage);
  if (!quote || quote.minimum!==order.minimum) throw new Error("Refresh the simulated quote.");
  const out=BigInt(quote.expected), balance=BigInt(state.balance), tokens=BigInt(state.tokens[symbol]??0);
  if(balance < (ada?amount:0n)+BATCH_FEE+DEPOSIT+DEMO_NETWORK_FEE || (!ada && tokens<amount)) throw new Error("Insufficient virtual balance.");
  const deltaAda=ada?-amount:out, deltaToken=ada?out:-amount;
  return {...state, balance:String(balance+deltaAda-BATCH_FEE-DEMO_NETWORK_FEE),
    tokens:{...state.tokens,[symbol]:String(tokens+deltaToken)},
    pools:{...state.pools,[order.asset]:{ada:String(BigInt(pool.ada)-deltaAda),min:String(BigInt(pool.min)-deltaToken)}},
    lastSwap:{symbol,paid:order.amount,received:quote.expected,time}};
}
