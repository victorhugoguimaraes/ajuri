use aiken/collection/list
use aiken/crypto.{VerificationKeyHash}
use aiken/interval
use aiken/primitive/bytearray
use cardano/address
use cardano/assets
use cardano/script_context.{ScriptContext}
use cardano/transaction.{InlineDatum, Output, OutputReference, Transaction}

pub type Stage {
  AwaitingOrganizer
  AwaitingCommunity
  Approved
}

pub type VaultDatum {
  supporter: VerificationKeyHash,
  refund_after: Int,
  stage: Stage,
}

pub type VaultAction {
  ApproveOrganizer
  ApproveCommunity
  Release
  Refund
}

pub const funding = 10_000_000

fn continuation(
  outputs: List<Output>,
  previous: Output,
  datum: VaultDatum,
) -> Bool {
  expect [next] = list.filter(
    outputs,
    fn(output) { output.address == previous.address },
  )
  expect InlineDatum(data) = next.datum
  expect next_datum: VaultDatum = data
  and {
    next_datum == datum,
    next.value == previous.value,
    next.reference_script == None,
  }
}

fn settle(
  outputs: List<Output>,
  previous: Output,
  recipient: VerificationKeyHash,
) -> Bool {
  and {
    !list.any(outputs, fn(output) { output.address == previous.address }),
    list.any(
      outputs,
      fn(output) {
        output.address == address.from_verification_key(recipient) && assets.lovelace_of(
          output.value,
        ) >= funding
      },
    ),
  }
}

validator milestone(
  organizer: VerificationKeyHash,
  community: VerificationKeyHash,
) {
  spend(
    datum_opt: Option<VaultDatum>,
    action: VaultAction,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect organizer != community
    expect Some(datum) = datum_opt
    expect Some(own) = transaction.find_input(tx.inputs, own_ref)
    expect own.output.value == assets.from_lovelace(funding)
    expect [_] = list.filter(
      tx.inputs,
      fn(input) { input.output.address == own.output.address },
    )

    when action is {
      Refund -> and {
          interval.is_entirely_after(tx.validity_range, datum.refund_after),
          list.has(tx.extra_signatories, datum.supporter),
          settle(tx.outputs, own.output, datum.supporter),
        }
      _ -> {
        expect
          interval.is_entirely_before(tx.validity_range, datum.refund_after)
        when (datum.stage, action) is {
          (AwaitingOrganizer, ApproveOrganizer) -> and {
              list.has(tx.extra_signatories, organizer),
              continuation(
                tx.outputs,
                own.output,
                VaultDatum { ..datum, stage: AwaitingCommunity },
              ),
            }
          (AwaitingCommunity, ApproveCommunity) -> and {
              list.has(tx.extra_signatories, community),
              continuation(
                tx.outputs,
                own.output,
                VaultDatum { ..datum, stage: Approved },
              ),
            }
          (Approved, Release) -> and {
              list.has(tx.extra_signatories, organizer),
              settle(tx.outputs, own.output, organizer),
            }
          _ -> False
        }
      }
    }
  }

  else(_ctx: ScriptContext) {
    False
  }
}

// Every campaign commits its ID to its own script address.
validator campaign_milestone(
  campaign: ByteArray,
  organizer: VerificationKeyHash,
  community: VerificationKeyHash,
) {
  spend(
    datum: Option<VaultDatum>,
    action: VaultAction,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect bytearray.length(campaign) == 16
    milestone.spend(organizer, community, datum, action, own_ref, tx)
  }

  else(_ctx: ScriptContext) {
    False
  }
}

const organizer_key =
  #"11111111111111111111111111111111111111111111111111111111"

const community_key =
  #"22222222222222222222222222222222222222222222222222222222"

const supporter_key =
  #"33333333333333333333333333333333333333333333333333333333"

fn fixture(stage: Stage) -> (VaultDatum, OutputReference, Output, Transaction) {
  let datum = VaultDatum { supporter: supporter_key, refund_after: 700, stage }
  let ref = OutputReference {
    transaction_id: #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    output_index: 0,
  }
  let output = Output {
    address: address.from_script(
      #"44444444444444444444444444444444444444444444444444444444",
    ),
    value: assets.from_lovelace(funding),
    datum: InlineDatum(datum),
    reference_script: None,
  }
  let tx = Transaction {
    ..transaction.placeholder,
    inputs: [transaction.Input { output_reference: ref, output }],
    validity_range: interval.between(100, 600),
  }
  (datum, ref, output, tx)
}

test organizer_approval_keeps_funds_and_supporter() {
  let (datum, ref, output, tx) = fixture(AwaitingOrganizer)
  let next = VaultDatum { ..datum, stage: AwaitingCommunity }
  milestone.spend(
    organizer_key,
    community_key,
    Some(datum),
    ApproveOrganizer,
    ref,
    Transaction {
      ..tx,
      extra_signatories: [organizer_key],
      outputs: [Output { ..output, datum: InlineDatum(next) }],
    },
  )
}

test organizer_cannot_approve_for_community() {
  let (datum, ref, output, tx) = fixture(AwaitingCommunity)
  let next = VaultDatum { ..datum, stage: Approved }
  !milestone.spend(
    organizer_key,
    community_key,
    Some(datum),
    ApproveCommunity,
    ref,
    Transaction {
      ..tx,
      extra_signatories: [organizer_key],
      outputs: [Output { ..output, datum: InlineDatum(next) }],
    },
  )
}

test community_approval_keeps_funds() {
  let (datum, ref, output, tx) = fixture(AwaitingCommunity)
  let next = VaultDatum { ..datum, stage: Approved }
  milestone.spend(
    organizer_key,
    community_key,
    Some(datum),
    ApproveCommunity,
    ref,
    Transaction {
      ..tx,
      extra_signatories: [community_key],
      outputs: [Output { ..output, datum: InlineDatum(next) }],
    },
  )
}

test release_rejects_skipping_community_approval() {
  let (datum, ref, output, tx) = fixture(AwaitingCommunity)
  !milestone.spend(
    organizer_key,
    community_key,
    Some(datum),
    Release,
    ref,
    Transaction {
      ..tx,
      extra_signatories: [organizer_key],
      outputs: [
        Output {
          ..output,
          address: address.from_verification_key(organizer_key),
          datum: transaction.NoDatum,
        },
      ],
    },
  )
}

test release_pays_full_amount_to_organizer() {
  let (datum, ref, output, tx) = fixture(Approved)
  milestone.spend(
    organizer_key,
    community_key,
    Some(datum),
    Release,
    ref,
    Transaction {
      ..tx,
      extra_signatories: [organizer_key],
      outputs: [
        Output {
          ..output,
          address: address.from_verification_key(organizer_key),
          datum: transaction.NoDatum,
        },
      ],
    },
  )
}

test release_rejects_wrong_destination() {
  let (datum, ref, output, tx) = fixture(Approved)
  !milestone.spend(
    organizer_key,
    community_key,
    Some(datum),
    Release,
    ref,
    Transaction {
      ..tx,
      extra_signatories: [organizer_key],
      outputs: [
        Output {
          ..output,
          address: address.from_verification_key(community_key),
          datum: transaction.NoDatum,
        },
      ],
    },
  )
}

test refund_only_after_deadline_and_to_supporter() {
  let (datum, ref, output, tx) = fixture(AwaitingCommunity)
  let refund = Transaction {
    ..tx,
    extra_signatories: [supporter_key],
    outputs: [
      Output {
        ..output,
        address: address.from_verification_key(supporter_key),
        datum: transaction.NoDatum,
      },
    ],
  }
  and {
    !milestone.spend(
      organizer_key,
      community_key,
      Some(datum),
      Refund,
      ref,
      refund,
    ),
    milestone.spend(
      organizer_key,
      community_key,
      Some(datum),
      Refund,
      ref,
      Transaction { ..refund, validity_range: interval.between(800, 900) },
    ),
  }
}
