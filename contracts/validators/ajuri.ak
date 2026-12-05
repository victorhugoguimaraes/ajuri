use aiken/collection/list
use aiken/crypto.{VerificationKeyHash}
use aiken/primitive/bytearray
use cardano/address
use cardano/assets
use cardano/script_context.{ScriptContext}
use cardano/transaction.{
  InlineDatum, Input, Output, OutputReference, Transaction,
}

/// Public audit anchor; payments and private records stay off-chain.
pub type CampaignDatum {
  owner: VerificationKeyHash,
  campaign_id: ByteArray,
  sequence: Int,
  last_event_hash: ByteArray,
}

pub type CampaignAction {
  AnchorEvent { event_hash: ByteArray }
}

pub fn valid_transition(
  before: CampaignDatum,
  after: CampaignDatum,
  event_hash: ByteArray,
) -> Bool {
  and {
    before.campaign_id != "",
    before.sequence >= 0,
    bytearray.length(event_hash) == 32,
    after.owner == before.owner,
    after.campaign_id == before.campaign_id,
    after.sequence == before.sequence + 1,
    after.last_event_hash == event_hash,
  }
}

validator campaign_registry {
  spend(
    datum_opt: Option<CampaignDatum>,
    action: CampaignAction,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect Some(datum) = datum_opt
    expect list.has(tx.extra_signatories, datum.owner)
    expect Some(own_input) = transaction.find_input(tx.inputs, own_ref)
    let own_address = own_input.output.address
    expect [single_input] = list.filter(
      tx.inputs,
      fn(input) { input.output.address == own_address },
    )
    expect [next_output] = list.filter(
      tx.outputs,
      fn(output) { output.address == own_address },
    )
    expect single_input.output_reference == own_ref
    expect InlineDatum(next_data) = next_output.datum
    expect next_datum: CampaignDatum = next_data
    expect next_output.value == own_input.output.value
    let AnchorEvent { event_hash } = action
    valid_transition(datum, next_datum, event_hash)
  }

  else(_ctx: ScriptContext) {
    False
  }
}

test anchor_advances_one_step() {
  let before = CampaignDatum {
    owner: #"00000000000000000000000000000000000000000000000000000000",
    campaign_id: "aurora",
    sequence: 0,
    last_event_hash: #"0000000000000000000000000000000000000000000000000000000000000000",
  }
  let after = CampaignDatum {
    ..before,
    sequence: 1,
    last_event_hash: #"1111111111111111111111111111111111111111111111111111111111111111",
  }
  valid_transition(
    before,
    after,
    #"1111111111111111111111111111111111111111111111111111111111111111",
  )
}

test anchor_rejects_skipped_sequence() {
  let before = CampaignDatum {
    owner: #"00000000000000000000000000000000000000000000000000000000000000000000",
    campaign_id: "aurora",
    sequence: 0,
    last_event_hash: #"0000000000000000000000000000000000000000000000000000000000000000",
  }
  let after = CampaignDatum {
    ..before,
    sequence: 2,
    last_event_hash: #"1111111111111111111111111111111111111111111111111111111111111111",
  }
  !valid_transition(
    before,
    after,
    #"1111111111111111111111111111111111111111111111111111111111111111",
  )
}

test anchor_rejects_wrong_owner() {
  let before = CampaignDatum {
    owner: #"00000000000000000000000000000000000000000000000000000000",
    campaign_id: "aurora",
    sequence: 0,
    last_event_hash: #"0000000000000000000000000000000000000000000000000000000000000000",
  }
  let after = CampaignDatum {
    ..before,
    owner: #"11111111111111111111111111111111111111111111111111111111",
    sequence: 1,
    last_event_hash: #"1111111111111111111111111111111111111111111111111111111111111111",
  }
  !valid_transition(
    before,
    after,
    #"1111111111111111111111111111111111111111111111111111111111111111",
  )
}

test anchor_rejects_short_hash() {
  let before = CampaignDatum {
    owner: #"00000000000000000000000000000000000000000000000000000000",
    campaign_id: "aurora",
    sequence: 0,
    last_event_hash: #"0000000000000000000000000000000000000000000000000000000000000000",
  }
  let after = CampaignDatum { ..before, sequence: 1, last_event_hash: #"1111" }
  !valid_transition(before, after, #"1111")
}

// Full spending-handler fixtures verify authorization and value preservation.
fn spending_fixture() -> (CampaignDatum, OutputReference, Transaction) {
  let before = CampaignDatum {
    owner: #"00000000000000000000000000000000000000000000000000000000",
    campaign_id: "aurora",
    sequence: 0,
    last_event_hash: #"0000000000000000000000000000000000000000000000000000000000000000",
  }
  let after = CampaignDatum {
    ..before,
    sequence: 1,
    last_event_hash: #"1111111111111111111111111111111111111111111111111111111111111111",
  }
  let before_data: Data = before
  let after_data: Data = after
  let reference = OutputReference {
    transaction_id: #"2222222222222222222222222222222222222222222222222222222222222222",
    output_index: 0,
  }
  let output = Output {
    address: address.from_script(
      #"33333333333333333333333333333333333333333333333333333333",
    ),
    value: assets.from_lovelace(2000000),
    datum: InlineDatum(before_data),
    reference_script: None,
  }
  let tx = Transaction {
    ..transaction.placeholder,
    inputs: [Input { output_reference: reference, output }],
    outputs: [Output { ..output, datum: InlineDatum(after_data) }],
    extra_signatories: [before.owner],
  }
  (before, reference, tx)
}

fn fixture_action() -> CampaignAction {
  AnchorEvent {
    event_hash: #"1111111111111111111111111111111111111111111111111111111111111111",
  }
}

test spending_accepts_owner_and_continuing_output() {
  let (before, reference, tx) = spending_fixture()
  campaign_registry.spend(Some(before), fixture_action(), reference, tx)
}

test spending_rejects_unsigned_owner() fail {
  let (before, reference, tx) = spending_fixture()
  campaign_registry.spend(
    Some(before),
    fixture_action(),
    reference,
    Transaction { ..tx, extra_signatories: [] },
  )
}

test spending_rejects_two_continuing_outputs() fail {
  let (before, reference, tx) = spending_fixture()
  campaign_registry.spend(
    Some(before),
    fixture_action(),
    reference,
    Transaction { ..tx, outputs: list.concat(tx.outputs, tx.outputs) },
  )
}

test spending_rejects_value_withdrawal() fail {
  let (before, reference, tx) = spending_fixture()
  expect [output] = tx.outputs
  campaign_registry.spend(
    Some(before),
    fixture_action(),
    reference,
    Transaction {
      ..tx,
      outputs: [Output { ..output, value: assets.from_lovelace(1000000) }],
    },
  )
}

test spending_rejects_missing_datum() fail {
  let (_, reference, tx) = spending_fixture()
  campaign_registry.spend(None, fixture_action(), reference, tx)
}

test spending_rejects_multiple_registry_inputs() fail {
  let (before, reference, tx) = spending_fixture()
  campaign_registry.spend(
    Some(before),
    fixture_action(),
    reference,
    Transaction { ..tx, inputs: list.concat(tx.inputs, tx.inputs) },
  )
}
