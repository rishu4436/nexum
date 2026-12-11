import {
  applyParamsToScript,
  builtinByteString,
  conStr,
  conStr0,
  conStr1,
  deserializeAddress,
  deserializeDatum,
  guard,
  integer,
  mint,
  output,
  outputReference,
  pubKeyAddress,
  referenceInput,
  resolveDataHash,
  resolveScriptHash,
  serializeAddressObj,
  spend,
  stringToHex,
  TxBuilder,
  validity,
  type BuiltTx,
  type BuiltinByteString,
  type ConStr,
  type Integer,
  type NetworkInput,
  type PlutusData,
  type PubKeyAddress,
  type TxWallet,
  type UTxO,
} from "@meshsdk/core";

import { bundledBlueprint, legacySaleBlueprint } from "./blueprint.generated.js";
import {
  findValidator,
  LANGUAGE_VERSION,
  type GiftCardProvider,
  type SeedUtxo,
} from "./contract.js";

const STATE_MARKER = stringToHex("NEXUM_STATE");
const OUTCOMES = ["open", "successful", "failed"] as const;
const MAX_LOVELACE = 45_000_000_000_000_000n;
const MAX_TOKEN_SUPPLY = 9_223_372_036_854_775_807n;
const PAYMENT_LOVELACE = 2_000_000n;
const SPEND = { contribute: 0, finalize: 1, settle: 2, refund: 3, recover: 4 } as const;
const MINT = { initialize: 0, issue: 1, burn: 2 } as const;
const PAYMENT = { allocation: 0, tokens: 1, principal: 2, refund: 3, inventory: 4 } as const;

type SaleOutcome = (typeof OUTCOMES)[number];

export type ProtectedSaleTerms = {
  treasury: string;
  tokenName: string;
  supply: bigint;
  lotTokens: bigint;
  lotLovelace: bigint;
  minLots: bigint;
  capLots: bigint;
  opensAt: bigint;
  closesAt: bigint;
  stateDeposit: bigint;
  positionDeposit: bigint;
};

type TermsData = ConStr<0, [
  BuiltinByteString, PubKeyAddress, BuiltinByteString, Integer, Integer, Integer,
  Integer, Integer, Integer, Integer, Integer, Integer,
]>;

type ChainTerms = Omit<ProtectedSaleTerms, "treasury" | "tokenName"> & {
  founder: string;
  treasury: PubKeyAddress;
  tokenNameHex: string;
};

type SaleState = {
  terms: ChainTerms;
  outcome: SaleOutcome;
  raised: bigint;
  outstanding: bigint;
  inventory: bigint;
};

type Position = { buyer: string; lots: bigint; receipt: string };
type StateData = ConStr<0, [ConStr<0, [TermsData, ConStr<number, []>, Integer, Integer, Integer]>]>;
type PositionData = ConStr<1, [ConStr<0, [PubKeyAddress, Integer, BuiltinByteString]>]>;

const jsonData = (content: PlutusData) => ({ type: "JSON" as const, content });
const inline = (content: PlutusData) => ({ type: "inline" as const, data: jsonData(content) });
const readDatum = <T>(utxo: UTxO): T => {
  if (!utxo.output.plutusData) throw new Error("Protected sale output has no inline datum");
  return deserializeDatum<T>(utxo.output.plutusData);
};

function encodeTerms(terms: ChainTerms): TermsData {
  return conStr0([
    builtinByteString(terms.founder), terms.treasury, builtinByteString(terms.tokenNameHex),
    integer(terms.supply), integer(terms.lotTokens), integer(terms.lotLovelace),
    integer(terms.minLots), integer(terms.capLots), integer(terms.opensAt), integer(terms.closesAt),
    integer(terms.stateDeposit), integer(terms.positionDeposit),
  ]);
}

function decodeTerms(data: TermsData): ChainTerms {
  const [founder, treasury, name, supply, lotTokens, lotLovelace, minLots, capLots,
    opensAt, closesAt, stateDeposit, positionDeposit] = data.fields;
  return {
    founder: founder.bytes, treasury, tokenNameHex: name.bytes,
    supply: BigInt(supply.int), lotTokens: BigInt(lotTokens.int), lotLovelace: BigInt(lotLovelace.int),
    minLots: BigInt(minLots.int), capLots: BigInt(capLots.int),
    opensAt: BigInt(opensAt.int), closesAt: BigInt(closesAt.int),
    stateDeposit: BigInt(stateDeposit.int), positionDeposit: BigInt(positionDeposit.int),
  };
}

function validateTerms(terms: ProtectedSaleTerms, name: string) {
  if (name.length < 2 || name.length > 62 || name === STATE_MARKER) {
    throw new Error("Use a token name of 1–31 bytes distinct from the sale marker");
  }
  if (terms.lotTokens <= 0n || terms.lotLovelace < PAYMENT_LOVELACE || terms.minLots <= 0n ||
      terms.capLots < terms.minLots || terms.capLots * terms.lotTokens > terms.supply ||
      terms.supply > MAX_TOKEN_SUPPLY) {
    throw new Error("Sale price, target, cap, or fixed supply is invalid");
  }
  if (terms.opensAt < 0n || terms.closesAt <= terms.opensAt || terms.closesAt > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error("Use an increasing sale window in POSIX milliseconds");
  }
  if (terms.stateDeposit < 3_000_000n || terms.stateDeposit > MAX_LOVELACE ||
      terms.positionDeposit < PAYMENT_LOVELACE || terms.capLots * terms.lotLovelace + terms.positionDeposit > MAX_LOVELACE) {
    throw new Error("Sale state or position deposit is invalid");
  }
}

/** Builds unsigned transactions for one sale, identified by its one-shot founder input. */
export class ProtectedSale {
  readonly policyId: string;
  readonly address: string;
  readonly stateUnit: string;
  private readonly builder: TxBuilder;
  private readonly script: { code: string; version: typeof LANGUAGE_VERSION };

  constructor(private readonly input: {
    anchor: SeedUtxo;
    provider: GiftCardProvider;
    wallet: TxWallet;
    network: NetworkInput;
    version?: 1 | 2;
  }) {
    const blueprint = input.version === 1 ? legacySaleBlueprint : bundledBlueprint;
    if (!blueprint) throw new Error("Build the on-chain blueprint before using ProtectedSale");
    const compiled = findValidator(blueprint, "protected_sale.mint");
    const { txHash, outputIndex } = input.anchor;
    const code = applyParamsToScript(compiled, [outputReference(txHash, outputIndex)], "JSON");
    this.script = { code, version: LANGUAGE_VERSION };
    this.builder = new TxBuilder({ provider: input.provider, network: input.network });
    this.policyId = resolveScriptHash(code, LANGUAGE_VERSION);
    this.address = this.builder.scriptAddress(this.script);
    this.stateUnit = this.policyId + STATE_MARKER;
  }

  async initialize(terms: ProtectedSaleTerms): Promise<BuiltTx> {
    const { utxos, changeAddress } = await this.builder.readPayer(this.input.wallet);
    const { txHash, outputIndex } = this.input.anchor;
    const anchor = utxos.find((utxo) => utxo.txHash === txHash && utxo.outputIndex === outputIndex);
    if (!anchor) throw new Error("The founder wallet does not hold the one-shot input");

    const name = stringToHex(terms.tokenName);
    validateTerms(terms, name);
    const founder = this.keyAddress(changeAddress).fields[0].fields[0].bytes;
    if (this.keyAddress(anchor.address).fields[0].fields[0].bytes !== founder) {
      throw new Error("The one-shot input must use the founder's payment key");
    }
    const chainTerms: ChainTerms = { ...terms, founder, treasury: this.keyAddress(terms.treasury), tokenNameHex: name };
    const state: SaleState = { terms: chainTerms, outcome: "open", raised: 0n, outstanding: 0n, inventory: terms.capLots };
    const excess = terms.supply - terms.capLots * terms.lotTokens;
    const parts = [
      spend.pubKey({ utxo: anchor }), guard.pubKey({ keyHash: founder }),
      await this.freshValidity(),
      this.mintAssets(MINT.initialize, { [STATE_MARKER]: 1n, [name]: terms.supply }),
      this.stateOutput(state),
    ];
    if (excess > 0n) {
      parts.push(this.payment(terms.treasury, STATE_MARKER, PAYMENT.allocation, { lovelace: PAYMENT_LOVELACE, [this.policyId + name]: excess }));
    }
    return this.builder.build(parts, { payer: this.input.wallet });
  }

  async contribute(lots: bigint): Promise<{ tx: BuiltTx; receipt: string }> {
    const { utxo, state } = await this.readState();
    if (state.outcome !== "open" || lots <= 0n || state.raised + lots > state.terms.capLots) {
      throw new Error("The sale cannot accept that number of lots");
    }
    const slot = await this.latestSlot();
    const opensAt = this.builder.slotAt(state.terms.opensAt, "up");
    const closesAt = this.builder.slotAt(state.terms.closesAt, "down");
    if (slot < opensAt || slot >= closesAt) throw new Error("The sale is outside its contribution window");
    const ttl = this.builder.slotAt(this.builder.timeAt(slot) + 120_000, "down");
    const { changeAddress } = await this.builder.readPayer(this.input.wallet);
    const buyer = this.keyAddress(changeAddress);
    const { txHash, outputIndex } = utxo.input;
    const receipt = resolveDataHash(outputReference(txHash, outputIndex), "JSON");
    const principal = lots * state.terms.lotLovelace;
    const deposit = state.terms.positionDeposit;
    const tx = await this.builder.build([
      this.spendOutput(utxo, SPEND.contribute, [buyer, integer(lots)]),
      this.mintAssets(MINT.issue, { [receipt]: 1n }),
      guard.pubKey({ address: changeAddress }),
      validity({ invalidBefore: slot, invalidHereafter: Math.min(closesAt, ttl) }),
      this.stateOutput({ ...state, raised: state.raised + lots }),
      output({
        address: this.address,
        value: { lovelace: principal + deposit, [this.policyId + receipt]: 1n },
        datum: inline(conStr1([conStr0([buyer, integer(lots), builtinByteString(receipt)])])),
      }),
    ], { payer: this.input.wallet });
    return { tx, receipt };
  }

  async finalize(): Promise<BuiltTx> {
    const { utxo, state } = await this.readState();
    if (state.outcome !== "open") throw new Error("The sale is already finalized");
    const slot = this.builder.slotAt(state.terms.closesAt, "up");
    if (await this.latestSlot() < slot) throw new Error("The sale has not reached its close");
    const succeeded = state.raised >= state.terms.minLots;
    return this.builder.build([
      this.spendOutput(utxo, SPEND.finalize), await this.freshValidity(slot),
      this.stateOutput({ ...state, outcome: succeeded ? "successful" : "failed", outstanding: succeeded ? state.raised : 0n }),
    ], { payer: this.input.wallet });
  }

  async settle(receipt: string): Promise<BuiltTx> {
    const { utxo, state } = await this.readState();
    if (state.outcome !== "successful") throw new Error("Only a successful sale can settle a token claim");
    const { utxo: positionUtxo, position } = await this.readPosition(receipt);
    const { lots, buyer } = position;
    const { treasury, tokenNameHex, lotTokens, lotLovelace, positionDeposit } = state.terms;
    return this.builder.build([
      this.spendOutput(utxo, SPEND.settle), this.spendOutput(positionUtxo, SPEND.settle),
      await this.freshValidity(),
      this.mintAssets(MINT.burn, { [receipt]: -1n }),
      this.stateOutput({ ...state, inventory: state.inventory - lots, outstanding: state.outstanding - lots }),
      this.payment(buyer, receipt, PAYMENT.tokens, { lovelace: positionDeposit, [this.policyId + tokenNameHex]: lots * lotTokens }),
      this.payment(this.decodeAddress(treasury), receipt, PAYMENT.principal, { lovelace: lots * lotLovelace }),
    ], { payer: this.input.wallet });
  }

  async refund(receipt: string): Promise<BuiltTx> {
    const { utxo, state } = await this.readState();
    if (state.outcome !== "failed") throw new Error("Only a failed sale can refund a contribution");
    const { utxo: positionUtxo, position } = await this.readPosition(receipt);
    const principal = position.lots * state.terms.lotLovelace;
    const deposit = state.terms.positionDeposit;
    return this.builder.build([
      referenceInput({ utxo }), this.spendOutput(positionUtxo, SPEND.refund),
      await this.freshValidity(),
      this.mintAssets(MINT.burn, { [receipt]: -1n }),
      this.payment(position.buyer, receipt, PAYMENT.refund, { lovelace: principal + deposit }),
    ], { payer: this.input.wallet });
  }

  async recoverInventory(): Promise<BuiltTx> {
    const { utxo, state } = await this.readState();
    const available = state.inventory - state.outstanding;
    if (state.outcome === "open" || available <= 0n) throw new Error("No unreserved inventory can be recovered");
    const { founder, treasury, tokenNameHex, lotTokens } = state.terms;
    return this.builder.build([
      this.spendOutput(utxo, SPEND.recover), guard.pubKey({ keyHash: founder }),
      await this.freshValidity(),
      this.stateOutput({ ...state, inventory: state.outstanding }),
      this.payment(this.decodeAddress(treasury), STATE_MARKER, PAYMENT.inventory, {
        lovelace: PAYMENT_LOVELACE, [this.policyId + tokenNameHex]: available * lotTokens,
      }),
    ], { payer: this.input.wallet });
  }

  async readState(): Promise<{ utxo: UTxO; state: SaleState }> {
    const utxo = await this.readMarkedOutput(this.stateUnit, "state");
    const datum = readDatum<StateData>(utxo);
    const [record] = datum.fields;
    const [terms, outcomeCode, raised, outstanding, inventory] = record.fields;
    // Mesh's lossless CBOR decoder returns constructor indexes as bigints at runtime.
    const outcome = OUTCOMES[Number(outcomeCode.constructor)];
    if (Number(datum.constructor) !== 0 || Number(record.constructor) !== 0 || !outcome) throw new Error("Invalid sale state datum");
    return { utxo, state: { terms: decodeTerms(terms), outcome, raised: BigInt(raised.int), outstanding: BigInt(outstanding.int), inventory: BigInt(inventory.int) } };
  }

  async readPosition(receipt: string): Promise<{ utxo: UTxO; position: Position }> {
    if (!/^[0-9a-f]{64}$/.test(receipt)) throw new Error("Invalid receipt identifier");
    const utxo = await this.readMarkedOutput(this.policyId + receipt, "position");
    return { utxo, position: this.readPositionOutput(utxo, receipt) };
  }

  readPositionOutput(utxo: UTxO, receipt: string): Position {
    if (utxo.output.address !== this.address || !utxo.output.amount.some(({ unit, quantity }) => unit === this.policyId + receipt && quantity === "1")) {
      throw new Error("The output does not hold the authenticated receipt");
    }
    const datum = readDatum<PositionData>(utxo);
    const [record] = datum.fields;
    const [buyer, lots, receiptData] = record.fields;
    if (Number(datum.constructor) !== 1 || Number(record.constructor) !== 0 || receiptData.bytes !== receipt) throw new Error("Invalid sale position datum");
    return { buyer: this.decodeAddress(buyer), lots: BigInt(lots.int), receipt };
  }

  payoutKind(utxo: UTxO, receipt: string) {
    if (!utxo.output.plutusData) return;
    try {
      const tag = readDatum<ConStr<0, [BuiltinByteString, BuiltinByteString, ConStr<number, []>]>>(utxo);
      if (Number(tag.constructor) !== 0 || tag.fields[0].bytes !== this.policyId || tag.fields[1].bytes !== receipt) return;
      const purpose = Number(tag.fields[2].constructor);
      return purpose === PAYMENT.tokens ? "claimed" : purpose === PAYMENT.refund ? "refunded" : purpose === PAYMENT.principal ? "treasury" : undefined;
    } catch { /* An unrelated output may contain arbitrary data. */ }
  }

  private stateOutput(state: SaleState) {
    const { terms, outcome, raised, outstanding, inventory } = state;
    const value: Record<string, bigint> = { lovelace: terms.stateDeposit, [this.stateUnit]: 1n };
    if (inventory > 0n) value[this.policyId + terms.tokenNameHex] = inventory * terms.lotTokens;
    return output({
      address: this.address,
      value,
      datum: inline(conStr0([conStr0([encodeTerms(terms), conStr(OUTCOMES.indexOf(outcome), []), integer(raised), integer(outstanding), integer(inventory)])])),
    });
  }

  private async readMarkedOutput(unit: string, label: string): Promise<UTxO> {
    const matches = (await this.input.provider.fetchAddressUTxOs(this.address, unit)).filter((utxo) =>
      utxo.output.address === this.address && utxo.output.amount.some((asset) => asset.unit === unit && asset.quantity === "1"),
    );
    if (matches.length !== 1) throw new Error(`Expected one authentic sale ${label} output, found ${matches.length}`);
    return matches[0]!;
  }

  private spendOutput(utxo: UTxO, action: number, fields: PlutusData[] = []) {
    return spend.plutus({ utxo, script: this.script, datum: "inline", redeemer: { data: jsonData(conStr(action, fields)) } });
  }

  private mintAssets(action: number, assets: Record<string, bigint>) {
    return mint.plutus({ script: this.script, redeemer: { data: jsonData(conStr(action, [])) }, assets });
  }

  private payment(address: string, receipt: string, kind: number, value: Record<string, bigint>) {
    return output({
      address, value,
      datum: inline(conStr0([builtinByteString(this.policyId), builtinByteString(receipt), conStr(kind, [])])),
    });
  }

  private keyAddress(address: string): PubKeyAddress {
    const { pubKeyHash, stakeCredentialHash, stakeScriptCredentialHash } = deserializeAddress(address);
    if (!pubKeyHash) throw new Error("The sale requires a payment key address");
    const encoded = pubKeyAddress(pubKeyHash, stakeScriptCredentialHash || stakeCredentialHash, Boolean(stakeScriptCredentialHash));
    if (this.decodeAddress(encoded) !== address) throw new Error("The payment address does not match the sale network or supported address format");
    return encoded;
  }

  private decodeAddress(address: PubKeyAddress): string {
    return serializeAddressObj(address, this.builder.network.networkId);
  }

  private async latestSlot(): Promise<number> {
    const block = await this.input.provider.get("blocks/latest");
    const slot = Number(block?.slot);
    if (!Number.isSafeInteger(slot) || slot < 0) throw new Error("The provider did not supply a valid latest block slot");
    return slot;
  }

  private async freshValidity(invalidBefore?: number) {
    const latest = await this.latestSlot();
    return validity({ invalidBefore, invalidHereafter: this.builder.slotAt(this.builder.timeAt(latest) + 240_000, "down") });
  }
}
