use aiken/builtin
use aiken/collection/dict
use aiken/collection/list
use aiken/crypto.{VerificationKeyHash, blake2b_256}
use aiken/interval.{Finite, Interval}
use aiken/primitive/bytearray
use cardano/address.{Address, Inline, Pointer, Script, VerificationKey, from_script}
use cardano/assets.{AssetName, Assets, PolicyId}
use cardano/transaction.{
  InlineDatum, Input, Output, OutputReference, Spend, Transaction, placeholder,
}
use helpers.{mock_output_reference, test_policy_id}

pub const state_marker: AssetName = "NEXUM_STATE"

pub type Terms {
  founder: VerificationKeyHash,
  treasury: Address,
  token_name: AssetName,
  supply: Int,
  lot_tokens: Int,
  lot_lovelace: Int,
  min_lots: Int,
  cap_lots: Int,
  opens_at: Int,
  closes_at: Int,
  state_deposit: Int,
  position_deposit: Int,
}

pub type Outcome {
  Open
  Successful
  Failed
}

pub type State {
  terms: Terms,
  outcome: Outcome,
  raised: Int,
  outstanding: Int,
  inventory: Int,
}

pub type Position {
  buyer: Address,
  lots: Int,
  receipt: AssetName,
}

pub type SaleDatum {
  SaleState(State)
  Contribution(Position)
}

pub type SaleSpend {
  Contribute { buyer: Address, lots: Int }
  Finalize
  Settle
  Refund
  RecoverInventory
}

pub type SaleMint {
  Initialize
  IssueReceipt
  BurnReceipt
}

pub type PaymentKind {
  InitialAllocation
  BuyerTokens
  TreasuryPrincipal
  BuyerRefund
  RecoveredInventory
}

pub type Payment {
  policy: PolicyId,
  receipt: AssetName,
  kind: PaymentKind,
}

validator protected_sale(anchor: OutputReference) {
  mint(action: SaleMint, policy: PolicyId, tx: Transaction) {
    let own_mint = assets.tokens(tx.mint, policy)
    when action is {
      Initialize -> initialize(anchor, policy, tx)
      IssueReceipt -> {
        let input = marker_input(tx.inputs, policy, state_marker)
        dict.to_pairs(own_mint) == [
          Pair(receipt_for(input.output_reference), 1),
        ]
      }
      BurnReceipt -> {
        expect [Pair(receipt, -1)] = dict.to_pairs(own_mint)
        let input = marker_input(tx.inputs, policy, receipt)
        expect InlineDatum(data) = input.output.datum
        expect Contribution(position): SaleDatum = data
        bytearray.length(receipt) == 32 && position.receipt == receipt
      }
    }
  }

  spend(
    datum: Option<SaleDatum>,
    action: SaleSpend,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect Some(input) = list.find(
      tx.inputs,
      fn(i) { i.output_reference == own_ref },
    )
    expect Script(policy) = input.output.address.payment_credential
    expect input.output.address == from_script(policy)
    expect Some(datum) = datum
    when datum is {
      SaleState(state) -> {
        expect input.output.value == state_value(policy, state)
        spend_state(policy, own_ref, state, action, tx)
      }
      Contribution(position) ->
        spend_position(policy, input.output, position, action, tx)
    }
  }

  else(_) {
    fail
  }
}

pub fn receipt_for(state_ref: OutputReference) -> AssetName {
  blake2b_256(builtin.serialise_data(state_ref))
}

fn state_value(policy: PolicyId, state: State) -> Assets {
  assets.from_lovelace(state.terms.state_deposit)
    |> assets.add(policy, state_marker, 1)
    |> assets.add(
        policy,
        state.terms.token_name,
        state.inventory * state.terms.lot_tokens,
      )
}

fn principal(terms: Terms, position: Position) -> Int {
  terms.lot_lovelace * position.lots
}

fn position_value(policy: PolicyId, terms: Terms, position: Position) -> Assets {
  assets.from_lovelace(principal(terms, position) + terms.position_deposit)
    |> assets.add(policy, position.receipt, 1)
}

fn is_marker(output: Output, policy: PolicyId, name: AssetName) -> Bool {
  output.address == from_script(policy) && assets.quantity_of(
    output.value,
    policy,
    name,
  ) == 1
}

fn marker_input(inputs: List<Input>, policy: PolicyId, name: AssetName) -> Input {
  expect [input] = list.filter(
    inputs,
    fn(i) { is_marker(i.output, policy, name) },
  )
  input
}

fn marker_output(
  outputs: List<Output>,
  policy: PolicyId,
  name: AssetName,
) -> Output {
  expect [output] = list.filter(outputs, fn(o) { is_marker(o, policy, name) })
  output
}

fn read_state(output: Output, policy: PolicyId) -> State {
  expect InlineDatum(data) = output.datum
  expect SaleState(state): SaleDatum = data
  expect
    output.reference_script == None && output.value == state_value(
      policy,
      state,
    )
  state
}

fn continues(tx: Transaction, policy: PolicyId, state: State) -> Bool {
  read_state(marker_output(tx.outputs, policy, state_marker), policy) == state
}

fn pay(tx: Transaction, address: Address, tag: Payment) -> Assets {
  expect [output] = list.filter(
    tx.outputs,
    fn(o) { o.address == address && o.datum == InlineDatum(tag) },
  )
  expect output.reference_script == None
  output.value
}

fn pay_tokens(
  tx: Transaction,
  address: Address,
  tag: Payment,
  name: AssetName,
  units: Int,
  min_lovelace: Int,
) -> Bool {
  let value = pay(tx, address, tag)
  let lovelace = assets.lovelace_of(value)
  let expected = assets.from_lovelace(lovelace)
    |> assets.add(tag.policy, name, units)
  lovelace >= min_lovelace && value == expected
}

fn valid_payout(address: Address) -> Bool {
  let payment_valid =
    when address.payment_credential is {
      VerificationKey(key) -> bytearray.length(key) == 28
      Script(_) -> False
    }
  let staking_valid =
    when address.stake_credential is {
      None -> True
      Some(Inline(VerificationKey(key))) -> bytearray.length(key) == 28
      Some(Inline(Script(script))) -> bytearray.length(script) == 28
      Some(Pointer { .. }) -> False
    }
  payment_valid && staking_valid
}

fn valid_terms(terms: Terms) -> Bool {
  let name_length = bytearray.length(terms.token_name)
  and {
    bytearray.length(terms.founder) == 28,
    valid_payout(terms.treasury),
    name_length > 0,
    name_length < 32,
    terms.token_name != state_marker,
    terms.lot_tokens > 0,
    terms.lot_lovelace >= 2_000_000,
    terms.min_lots > 0,
    terms.min_lots <= terms.cap_lots,
    terms.cap_lots * terms.lot_tokens <= terms.supply,
    terms.supply <= 9_223_372_036_854_775_807,
    terms.opens_at >= 0,
    terms.closes_at > terms.opens_at,
    terms.closes_at <= 9_223_372_036_854_775_807,
    terms.state_deposit >= 3_000_000,
    terms.state_deposit <= 45_000_000_000_000_000,
    terms.position_deposit >= 2_000_000,
    terms.cap_lots * terms.lot_lovelace + terms.position_deposit <= 45_000_000_000_000_000,
  }
}

fn initialize(
  anchor: OutputReference,
  policy: PolicyId,
  tx: Transaction,
) -> Bool {
  let state = read_state(
    marker_output(tx.outputs, policy, state_marker),
    policy,
  )
  let terms = state.terms
  expect Some(seed) = list.find(
    tx.inputs,
    fn(i) { i.output_reference == anchor },
  )
  let expected_mint = assets.from_asset(policy, state_marker, 1)
    |> assets.add(policy, terms.token_name, terms.supply)
  let founder_units = terms.supply - terms.cap_lots * terms.lot_tokens
  and {
    valid_terms(terms),
    seed.output.address.payment_credential == VerificationKey(terms.founder),
    list.has(tx.extra_signatories, terms.founder),
    state.outcome == Open,
    state.raised == 0,
    state.outstanding == 0,
    state.inventory == terms.cap_lots,
    assets.tokens(tx.mint, policy) == assets.tokens(expected_mint, policy),
    if founder_units == 0 {
      True
    } else {
      pay_tokens(
        tx,
        terms.treasury,
        Payment { policy, receipt: state_marker, kind: InitialAllocation },
        terms.token_name,
        founder_units,
        0,
      )
    },
  }
}

fn in_sale_window(range: Interval, terms: Terms) -> Bool {
  expect Finite(lower) = range.lower_bound.bound_type
  expect Finite(upper) = range.upper_bound.bound_type
  lower >= terms.opens_at && lower < upper && (
    upper < terms.closes_at || upper == terms.closes_at && !range.upper_bound.is_inclusive
  )
}

fn exact_mint(
  tx: Transaction,
  policy: PolicyId,
  receipt: AssetName,
  amount: Int,
) -> Bool {
  dict.to_pairs(assets.tokens(tx.mint, policy)) == [Pair(receipt, amount)]
}

fn has_no_mint(tx: Transaction, policy: PolicyId) -> Bool {
  dict.to_pairs(assets.tokens(tx.mint, policy)) == []
}

fn contribute(
  tx: Transaction,
  policy: PolicyId,
  own_ref: OutputReference,
  state: State,
  buyer: Address,
  lots: Int,
) -> Bool {
  expect VerificationKey(buyer_key) = buyer.payment_credential
  expect valid_payout(buyer)
  let receipt = receipt_for(own_ref)
  let position = Position { buyer, lots, receipt }
  let raised = state.raised + lots
  let receipt_output = marker_output(tx.outputs, policy, receipt)
  and {
    state.outcome == Open,
    lots > 0,
    raised <= state.terms.cap_lots,
    in_sale_window(tx.validity_range, state.terms),
    list.has(tx.extra_signatories, buyer_key),
    exact_mint(tx, policy, receipt, 1),
    receipt_output.datum == InlineDatum(Contribution(position)),
    receipt_output.reference_script == None,
    receipt_output.value == position_value(policy, state.terms, position),
    continues(tx, policy, State { ..state, raised }),
  }
}

fn spend_state(
  policy: PolicyId,
  own_ref: OutputReference,
  state: State,
  action: SaleSpend,
  tx: Transaction,
) -> Bool {
  let terms = state.terms
  when action is {
    Contribute { buyer, lots } ->
      contribute(tx, policy, own_ref, state, buyer, lots)
    Finalize -> {
      expect Finite(lower) = tx.validity_range.lower_bound.bound_type
      let succeeded = state.raised >= terms.min_lots
      let next = State {
        ..state,
        outcome: if succeeded {
          Successful
        } else {
          Failed
        },
        outstanding: if succeeded {
          state.raised
        } else {
          0
        },
      }
      state.outcome == Open && lower >= terms.closes_at && has_no_mint(
        tx,
        policy,
      ) && continues(tx, policy, next)
    }
    Settle -> settle(tx, policy, state)
    RecoverInventory -> {
      let available = state.inventory - state.outstanding
      and {
        state.outcome != Open,
        available > 0,
        list.has(tx.extra_signatories, terms.founder),
        has_no_mint(tx, policy),
        continues(tx, policy, State { ..state, inventory: state.outstanding }),
        pay_tokens(
          tx,
          terms.treasury,
          Payment { policy, receipt: state_marker, kind: RecoveredInventory },
          terms.token_name,
          available * terms.lot_tokens,
          0,
        ),
      }
    }
    Refund -> False
  }
}

fn settle(tx: Transaction, policy: PolicyId, state: State) -> Bool {
  expect [Pair(receipt, -1)] = dict.to_pairs(assets.tokens(tx.mint, policy))
  let input = marker_input(tx.inputs, policy, receipt)
  expect InlineDatum(data) = input.output.datum
  expect Contribution(position): SaleDatum = data
  let terms = state.terms
  let next = State {
    ..state,
    inventory: state.inventory - position.lots,
    outstanding: state.outstanding - position.lots,
  }
  and {
    state.outcome == Successful,
    position.lots > 0,
    position.lots <= state.outstanding,
    position.receipt == receipt,
    input.output.value == position_value(policy, terms, position),
    continues(tx, policy, next),
    pay_tokens(
      tx,
      position.buyer,
      Payment { policy, receipt, kind: BuyerTokens },
      terms.token_name,
      position.lots * terms.lot_tokens,
      terms.position_deposit,
    ),
    pay(
      tx,
      terms.treasury,
      Payment { policy, receipt, kind: TreasuryPrincipal },
    ) == assets.from_lovelace(principal(terms, position)),
  }
}

fn spend_position(
  policy: PolicyId,
  output: Output,
  position: Position,
  action: SaleSpend,
  tx: Transaction,
) -> Bool {
  let receipt = position.receipt
  expect bytearray.length(receipt) == 32 && is_marker(output, policy, receipt)
  expect exact_mint(tx, policy, receipt, -1)
  when action is {
    Settle -> {
      let state = marker_input(tx.inputs, policy, state_marker)
      let expected: Data = Settle
      list.has(tx.redeemers, Pair(Spend(state.output_reference), expected))
    }
    Refund -> {
      let state = read_state(
        marker_input(tx.reference_inputs, policy, state_marker).output,
        policy,
      )
      let value = assets.from_lovelace(
        principal(state.terms, position) + state.terms.position_deposit,
      )
      state.outcome == Failed && output.value == position_value(
        policy,
        state.terms,
        position,
      ) && pay(
        tx,
        position.buyer,
        Payment { policy, receipt, kind: BuyerRefund },
      ) == value
    }
    _ -> False
  }
}

const founder_key = #"11111111111111111111111111111111111111111111111111111111"

const buyer_key = #"22222222222222222222222222222222222222222222222222222222"

fn sample_state(outcome: Outcome, raised: Int) -> State {
  State {
    terms: Terms {
      founder: founder_key,
      treasury: address.from_verification_key(founder_key),
      token_name: "NXM",
      supply: 100,
      lot_tokens: 10,
      lot_lovelace: 2_000_000,
      min_lots: 5,
      cap_lots: 10,
      opens_at: 1_000,
      closes_at: 2_000,
      state_deposit: 3_000_000,
      position_deposit: 2_000_000,
    },
    outcome,
    raised,
    outstanding: if outcome == Successful {
      raised
    } else {
      0
    },
    inventory: 10,
  }
}

test rejects_short_treasury_credential_at_creation() {
  let terms = sample_state(Open, 0).terms
  !valid_terms(
    Terms { ..terms, treasury: address.from_verification_key(#"ab") },
  )
}

test validates_base_payout_credentials() {
  let enterprise = address.from_verification_key(founder_key)
  and {
    valid_payout(enterprise),
    valid_payout(address.with_delegation_key(enterprise, buyer_key)),
    valid_payout(address.with_delegation_script(enterprise, test_policy_id)),
    !valid_payout(address.with_delegation_key(enterprise, #"ab")),
    !valid_payout(
      Address {
        ..enterprise,
        stake_credential: Some(Pointer {
          slot_number: 1,
          transaction_index: 0,
          certificate_index: 0,
        }),
      },
    ),
  }
}

fn test_output(address: Address, value: Assets, datum: Data) -> Output {
  Output { address, value, datum: InlineDatum(datum), reference_script: None }
}

fn test_state_output(state: State) -> Output {
  test_output(
    from_script(test_policy_id),
    state_value(test_policy_id, state),
    SaleState(state),
  )
}

fn test_state_input(state: State) -> Input {
  Input {
    output_reference: mock_output_reference(0),
    output: test_state_output(state),
  }
}

fn test_position() -> Position {
  Position {
    buyer: address.from_verification_key(buyer_key),
    lots: 2,
    receipt: receipt_for(mock_output_reference(0)),
  }
}

fn test_position_output(state: State, position: Position) -> Output {
  test_output(
    from_script(test_policy_id),
    position_value(test_policy_id, state.terms, position),
    Contribution(position),
  )
}

fn test_position_input(state: State, position: Position) -> Input {
  Input {
    output_reference: mock_output_reference(1),
    output: test_position_output(state, position),
  }
}

fn test_payment(receipt: AssetName, kind: PaymentKind) -> Payment {
  Payment { policy: test_policy_id, receipt, kind }
}

fn initialization_tx(state: State) -> Transaction {
  let seed = Input {
    output_reference: mock_output_reference(2),
    output: test_output(
      state.terms.treasury,
      assets.from_lovelace(5_000_000),
      0,
    ),
  }
  Transaction {
    ..placeholder,
    inputs: [seed],
    outputs: [test_state_output(state)],
    extra_signatories: [founder_key],
    mint: assets.from_asset(test_policy_id, state_marker, 1)
      |> assets.add(test_policy_id, state.terms.token_name, state.terms.supply),
  }
}

test initializes_fixed_supply() {
  protected_sale.mint(
    mock_output_reference(2),
    Initialize,
    test_policy_id,
    initialization_tx(sample_state(Open, 0)),
  )
}

test initialization_requires_one_shot_input() fail {
  protected_sale.mint(
    mock_output_reference(99),
    Initialize,
    test_policy_id,
    initialization_tx(sample_state(Open, 0)),
  )
}

test initialization_checks_the_entire_mint_map() fail {
  let tx = initialization_tx(sample_state(Open, 0))
  let mint = assets.add(tx.mint, test_policy_id, "UNRELATED", 1)
  protected_sale.mint(
    mock_output_reference(2),
    Initialize,
    test_policy_id,
    Transaction { ..tx, mint },
  )
}

test initialization_requires_the_founder_signer() fail {
  let tx = initialization_tx(sample_state(Open, 0))
  protected_sale.mint(
    mock_output_reference(2),
    Initialize,
    test_policy_id,
    Transaction { ..tx, extra_signatories: [buyer_key] },
  )
}

fn contribution_tx(state: State, position: Position) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [test_state_input(state)],
    outputs: [
      test_state_output(State { ..state, raised: state.raised + position.lots }),
      test_position_output(state, position),
    ],
    extra_signatories: [buyer_key],
    mint: assets.from_asset(test_policy_id, position.receipt, 1),
    validity_range: interval.between(1_000, 1_999),
  }
}

fn run_state(state: State, action: SaleSpend, tx: Transaction) -> Bool {
  protected_sale.spend(
    mock_output_reference(2),
    Some(SaleState(state)),
    action,
    mock_output_reference(0),
    tx,
  )
}

fn run_position(position: Position, action: SaleSpend, tx: Transaction) -> Bool {
  protected_sale.spend(
    mock_output_reference(2),
    Some(Contribution(position)),
    action,
    mock_output_reference(1),
    tx,
  )
}

fn contribute_action(position: Position) -> SaleSpend {
  Contribute { buyer: position.buyer, lots: position.lots }
}

test contributes_exactly_at_cap_with_authentic_receipt() {
  let state = sample_state(Open, 8)
  let position = test_position()
  let tx = contribution_tx(state, position)
  run_state(state, contribute_action(position), tx) && protected_sale.mint(
    mock_output_reference(2),
    IssueReceipt,
    test_policy_id,
    tx,
  )
}

test contribution_past_cap_is_rejected() fail {
  let state = sample_state(Open, 9)
  let position = test_position()
  run_state(
    state,
    contribute_action(position),
    contribution_tx(state, position),
  )
}

test contribution_requires_the_bound_buyer_signer() fail {
  let state = sample_state(Open, 0)
  let position = test_position()
  let tx = contribution_tx(state, position)
  run_state(
    state,
    contribute_action(position),
    Transaction { ..tx, extra_signatories: [founder_key] },
  )
}

test contribution_rejects_an_inclusive_close_bound() fail {
  let state = sample_state(Open, 0)
  let position = test_position()
  let tx = contribution_tx(state, position)
  run_state(
    state,
    contribute_action(position),
    Transaction { ..tx, validity_range: interval.between(1_000, 2_000) },
  )
}

test contribution_cannot_change_terms() fail {
  let state = sample_state(Open, 0)
  let position = test_position()
  let tx = contribution_tx(state, position)
  let changed_terms = Terms { ..state.terms, lot_lovelace: 3_000_000 }
  let next = State { ..state, terms: changed_terms, raised: 2 }
  run_state(
    state,
    contribute_action(position),
    Transaction {
      ..tx,
      outputs: [test_state_output(next), test_position_output(state, position)],
    },
  )
}

fn finalize_tx(state: State, next: State, lower: Int) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [test_state_input(state)],
    outputs: [test_state_output(next)],
    validity_range: interval.after(lower),
  }
}

test target_equality_succeeds_at_close_without_founder() {
  run_state(
    sample_state(Open, 5),
    Finalize,
    finalize_tx(sample_state(Open, 5), sample_state(Successful, 5), 2_000),
  )
}

test below_target_finalizes_as_failed() {
  run_state(
    sample_state(Open, 4),
    Finalize,
    finalize_tx(sample_state(Open, 4), sample_state(Failed, 4), 2_000),
  )
}

test finalization_before_close_is_rejected() fail {
  run_state(
    sample_state(Open, 10),
    Finalize,
    finalize_tx(sample_state(Open, 10), sample_state(Successful, 10), 1_999),
  )
}

test finalization_cannot_change_a_terminal_outcome() fail {
  run_state(
    sample_state(Failed, 4),
    Finalize,
    finalize_tx(sample_state(Failed, 4), sample_state(Successful, 4), 2_000),
  )
}

fn settlement_tx(
  state: State,
  position: Position,
  treasury_payment: Int,
) -> Transaction {
  let action: Data = Settle
  let next = State {
    ..state,
    inventory: state.inventory - position.lots,
    outstanding: state.outstanding - position.lots,
  }
  let buyer_value = assets.from_lovelace(state.terms.position_deposit)
    |> assets.add(
        test_policy_id,
        state.terms.token_name,
        position.lots * state.terms.lot_tokens,
      )
  Transaction {
    ..placeholder,
    inputs: [test_state_input(state), test_position_input(state, position)],
    outputs: [
      test_state_output(next),
      test_output(
        position.buyer,
        buyer_value,
        test_payment(position.receipt, BuyerTokens),
      ),
      test_output(
        state.terms.treasury,
        assets.from_lovelace(treasury_payment),
        test_payment(position.receipt, TreasuryPrincipal),
      ),
    ],
    mint: assets.from_asset(test_policy_id, position.receipt, -1),
    redeemers: [Pair(Spend(mock_output_reference(0)), action)],
  }
}

test settles_claim_and_treasury_atomically() {
  let state = sample_state(Successful, 5)
  let position = test_position()
  let tx = settlement_tx(state, position, 4_000_000)
  run_state(state, Settle, tx) && run_position(position, Settle, tx) && protected_sale.mint(
    mock_output_reference(2),
    BurnReceipt,
    test_policy_id,
    tx,
  )
}

test settlement_rejects_treasury_underpayment() fail {
  let state = sample_state(Successful, 5)
  run_state(state, Settle, settlement_tx(state, test_position(), 3_999_999))
}

test settlement_requires_the_state_settlement_redeemer() fail {
  let position = test_position()
  let tx = settlement_tx(sample_state(Successful, 5), position, 4_000_000)
  run_position(position, Settle, Transaction { ..tx, redeemers: [] })
}

fn refund_tx(
  state: State,
  position: Position,
  recipient: Address,
  amount: Int,
) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [test_position_input(state, position)],
    reference_inputs: [test_state_input(state)],
    outputs: [
      test_output(
        recipient,
        assets.from_lovelace(amount),
        test_payment(position.receipt, BuyerRefund),
      ),
    ],
    mint: assets.from_asset(test_policy_id, position.receipt, -1),
  }
}

test failed_sale_refunds_without_founder_or_state_spend() {
  let position = test_position()
  let tx = refund_tx(
    sample_state(Failed, 2),
    position,
    position.buyer,
    6_000_000,
  )
  run_position(position, Refund, tx) && protected_sale.mint(
    mock_output_reference(2),
    BurnReceipt,
    test_policy_id,
    tx,
  )
}

test refund_rejects_a_successful_outcome() fail {
  let position = test_position()
  run_position(
    position,
    Refund,
    refund_tx(sample_state(Successful, 5), position, position.buyer, 6_000_000),
  )
}

test refund_requires_the_authentic_outcome_marker() fail {
  let position = test_position()
  let state = sample_state(Failed, 2)
  let tx = refund_tx(state, position, position.buyer, 6_000_000)
  let input = test_state_input(state)
  let counterfeit = Input {
    ..input,
    output: Output { ..input.output, value: assets.from_lovelace(3_000_000) },
  }
  run_position(
    position,
    Refund,
    Transaction { ..tx, reference_inputs: [counterfeit] },
  )
}

test refund_rejects_a_different_recipient() fail {
  let position = test_position()
  let state = sample_state(Failed, 2)
  run_position(
    position,
    Refund,
    refund_tx(state, position, state.terms.treasury, 6_000_000),
  )
}

test refund_returns_the_deposit_as_well_as_the_principal() fail {
  let position = test_position()
  run_position(
    position,
    Refund,
    refund_tx(sample_state(Failed, 2), position, position.buyer, 4_000_000),
  )
}
