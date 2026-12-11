import {
  deserializeDatum, TxBuilder, type ConStr, type BuiltinByteString,
  type Integer, type List, type NetworkInput, type TxWallet, type UTxO,
} from "@meshsdk/core";
import {
  cancelParts, claimParts, lockParts, vestedQuantity, vestingScriptAddress,
  type Credential, type VestingDatum,
} from "@contracts-library/meshjs";

import type { GiftCardProvider } from "./contract.js";

export const TEAM_VESTING_HASH = "22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1";
export const teamVestingAddress = () => vestingScriptAddress(0);

type CredentialData = ConStr<0 | 1, [BuiltinByteString]>;
type AssetData = ConStr<0, [BuiltinByteString, BuiltinByteString, Integer]>;
type VestingData = ConStr<0, [CredentialData, CredentialData, List<AssetData>, Integer, Integer, Integer]>;

function credential(data: CredentialData): Credential {
  const variant = Number(data.constructor);
  const hash = data.fields[0].bytes;
  if ((variant !== 0 && variant !== 1) || !/^[a-f0-9]{56}$/.test(hash)) throw new Error("Invalid vesting credential");
  return { kind: variant === 0 ? "key" : "script", hash };
}

export function readTeamVesting(utxo: UTxO): VestingDatum {
  if (utxo.output.address !== teamVestingAddress() || !utxo.output.plutusData) throw new Error("The input is not a ContractsLibrary vesting output");
  const datum = deserializeDatum<VestingData>(utxo.output.plutusData);
  if (Number(datum.constructor) !== 0 || datum.fields.length !== 6) throw new Error("Invalid vesting datum");
  const [beneficiary, locker, bundle, start, end, recovery] = datum.fields;
  const startTime = Number(start.int);
  const endTime = Number(end.int);
  const recoveryTime = Number(recovery.int);
  if (![startTime, endTime, recoveryTime].every(Number.isSafeInteger) || startTime >= endTime || endTime >= recoveryTime) throw new Error("Invalid vesting schedule");
  return {
    beneficiary: credential(beneficiary), locker: credential(locker), startTime, endTime, recoveryTime,
    vesting: bundle.list.map((asset) => {
      const [policyId, assetName, total] = asset.fields;
      return { policyId: policyId.bytes, assetName: assetName.bytes, total: BigInt(total.int) };
    }),
  };
}

export function teamVestingProgress(datum: VestingDatum, utxo: UTxO, now: number) {
  return datum.vesting.map(({ policyId, assetName, total }) => {
    const unit = policyId + assetName || "lovelace";
    const actual = BigInt(utxo.output.amount.find((asset) => asset.unit === unit)?.quantity ?? "0");
    const remaining = actual > total ? total : actual;
    const claimed = total - remaining;
    const unlocked = vestedQuantity(total, datum.startTime, datum.endTime, now);
    return { unit, total, remaining, claimed, claimable: unlocked > claimed ? unlocked - claimed : 0n };
  });
}

export class TeamVesting {
  private readonly builder: TxBuilder;

  constructor(network: NetworkInput, provider: GiftCardProvider) {
    this.builder = new TxBuilder({ network, provider });
    if (this.builder.network.networkId !== 0) throw new Error("NEXUM vesting uses Cardano test networks");
  }

  lock(datum: VestingDatum, payer: TxWallet) {
    return this.builder.build(lockParts({ datum, networkId: 0, minUtxoLovelace: 3_000_000n }), { payer });
  }

  claim(utxo: UTxO, validFrom: number, payer: TxWallet) {
    const datum = readTeamVesting(utxo);
    if (!teamVestingProgress(datum, utxo, validFrom).some(({ claimable }) => claimable > 0n)) throw new Error("No units are currently claimable");
    return this.builder.build(claimParts({ vestingUtxo: utxo, datum, validFrom, minUtxoLovelace: 3_000_000n }), { payer });
  }

  recover(utxo: UTxO, validFrom: number, payer: TxWallet) {
    const datum = readTeamVesting(utxo);
    if (validFrom < datum.recoveryTime) throw new Error("The locker recovery window has not opened");
    return this.builder.build(cancelParts({ vestingUtxo: utxo, datum, validFrom }), { payer });
  }
}
