use aiken/interval
use cardano/address
use cardano/assets
use cardano/transaction.{
  InlineDatum, NoDatum, Output, OutputReference, Transaction,
}
use expense_vault.{
  Ballot, Claim, Donation, Expense, Pay, Reject, VaultDatum, accepted, can_claim,
  majority, refundable_share, replaceable, spendable, valid_panels, vote_allowed,
}

test two_votes_are_needed_for_three_selected_people() {
  majority(3, 2) && !majority(3, 1)
}

test three_votes_are_needed_for_five_selected_people() {
  majority(5, 3) && !majority(5, 2)
}

test panels_must_be_disjoint_and_have_three_members() {
  let first = [#"01", #"02", #"03"]
  let second = [#"04", #"05", #"06"]
  valid_panels(first, second) && !valid_panels(first, [#"03", #"04", #"05"]) && !valid_panels(
    first,
    [#"04", #"05"],
  ) && !valid_panels([#"01", #"01", #"02"], second)
}

test each_panel_needs_its_own_majority() {
  accepted(3, 2, 3, 2) && !accepted(3, 2, 3, 1) && !accepted(5, 2, 3, 2)
}

test only_selected_people_can_vote_once() {
  let first = [#"01", #"02", #"03"]
  let second = [#"04", #"05", #"06"]
  vote_allowed(first, second, [], #"02") && !vote_allowed(
    first,
    second,
    [#"02"],
    #"02",
  ) && !vote_allowed(first, second, [], #"07")
}

test replacement_cannot_remove_a_vote_or_repeat_a_member() {
  let first_panel = [#"01", #"02", #"03"]
  let second_panel = [#"04", #"05", #"06"]
  replaceable(first_panel, second_panel, [#"01"], #"02", #"07") && !replaceable(
    first_panel,
    second_panel,
    [#"01"],
    #"01",
    #"07",
  ) && !replaceable(first_panel, second_panel, [], #"02", #"04")
}

test each_donor_keeps_a_refundable_floor() {
  !spendable(8_000_000, 2, 3_000_000) && spendable(10_000_000, 2, 3_000_000) && refundable_share(
    10_000_000,
    2,
    2_000_000,
    8_000_000,
  ) == 2_000_000
}

test donor_can_claim_only_once_after_close() {
  can_claim([#"01", #"02"], [], #"01") && !can_claim(
    [#"01", #"02"],
    [#"01"],
    #"01",
  ) && !can_claim([#"01", #"02"], [], #"03")
}

const organizer = #"11111111111111111111111111111111111111111111111111111111"

const supplier = #"22222222222222222222222222222222222222222222222222222222"

const campaign_id = #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

const first =
  [
    #"01010101010101010101010101010101010101010101010101010101",
    #"02020202020202020202020202020202020202020202020202020202",
    #"03030303030303030303030303030303030303030303030303030303",
  ]

const second =
  [
    #"04040404040404040404040404040404040404040404040404040404",
    #"05050505050505050505050505050505050505050505050505050505",
    #"06060606060606060606060606060606060606060606060606060606",
  ]

fn fixture(
  votes: List<Ballot>,
  destination: ByteArray,
) -> (VaultDatum, OutputReference, Transaction) {
  let expense = Expense {
    proof_hash: #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    amount: 3_000_000,
    recipient: supplier,
    first,
    second,
    ballots: votes,
    deadline: 500,
  }
  let datum = VaultDatum {
    donations: [Donation { donor: organizer, amount: 10_000_000 }],
    active: Some(expense),
    paid: 0,
    closed: False,
    closing_balance: 0,
    claimed: [],
  }
  let ref = OutputReference {
    transaction_id: #"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
    output_index: 0,
  }
  let script_address = address.from_script(
    #"dddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
  )
  let own = Output {
    address: script_address,
    value: assets.from_lovelace(10_000_000),
    datum: InlineDatum(datum),
    reference_script: None,
  }
  let next = Output {
    address: script_address,
    value: assets.from_lovelace(7_000_000),
    datum: InlineDatum(VaultDatum { ..datum, active: None, paid: 3_000_000 }),
    reference_script: None,
  }
  let payout = Output {
    address: address.from_verification_key(destination),
    value: assets.from_lovelace(3_000_000),
    datum: NoDatum,
    reference_script: None,
  }
  let tx = Transaction {
    ..transaction.placeholder,
    inputs: [transaction.Input { output_reference: ref, output: own }],
    outputs: [next, payout],
    extra_signatories: [organizer],
  }
  (datum, ref, tx)
}

test partial_payment_requires_two_majorities() {
  let (datum, ref, tx) = fixture([], supplier)
  !expense_vault.campaign.spend(
    campaign_id,
    organizer,
    Some(datum),
    Pay,
    ref,
    tx,
  )
}

test partial_payment_preserves_remainder_and_pays_supplier() {
  let voters = [
    Ballot {
      voter: #"01010101010101010101010101010101010101010101010101010101",
      support: True,
    },
    Ballot {
      voter: #"02020202020202020202020202020202020202020202020202020202",
      support: True,
    },
    Ballot {
      voter: #"04040404040404040404040404040404040404040404040404040404",
      support: True,
    },
    Ballot {
      voter: #"05050505050505050505050505050505050505050505050505050505",
      support: True,
    },
  ]
  let (datum, ref, tx) = fixture(voters, supplier)
  expense_vault.campaign.spend(
    campaign_id,
    organizer,
    Some(datum),
    Pay,
    ref,
    tx,
  )
}

test partial_payment_rejects_wrong_supplier() {
  let voters = [
    Ballot {
      voter: #"01010101010101010101010101010101010101010101010101010101",
      support: True,
    },
    Ballot {
      voter: #"02020202020202020202020202020202020202020202020202020202",
      support: True,
    },
    Ballot {
      voter: #"04040404040404040404040404040404040404040404040404040404",
      support: True,
    },
    Ballot {
      voter: #"05050505050505050505050505050505050505050505050505050505",
      support: True,
    },
  ]
  let (datum, ref, tx) = fixture(voters, organizer)
  !expense_vault.campaign.spend(
    campaign_id,
    organizer,
    Some(datum),
    Pay,
    ref,
    tx,
  )
}

test final_claim_returns_remaining_balance_once() {
  let (datum, ref, original) = fixture([], supplier)
  expect [old_input] = original.inputs
  let closed = VaultDatum {
    ..datum,
    active: None,
    closed: True,
    closing_balance: 10_000_000,
  }
  let own = Output { ..old_input.output, datum: InlineDatum(closed) }
  let payout = Output {
    address: address.from_verification_key(organizer),
    value: assets.from_lovelace(8_000_000),
    datum: NoDatum,
    reference_script: None,
  }
  let overhead = Output { ..payout, value: assets.from_lovelace(2_000_000) }
  let tx = Transaction {
    ..transaction.placeholder,
    inputs: [transaction.Input { output_reference: ref, output: own }],
    outputs: [payout, overhead],
    extra_signatories: [organizer],
  }
  expense_vault.campaign.spend(
    campaign_id,
    organizer,
    Some(closed),
    Claim { donor: organizer },
    ref,
    tx,
  ) && !expense_vault.campaign.spend(
    campaign_id,
    organizer,
    Some(VaultDatum { ..closed, claimed: [organizer] }),
    Claim { donor: organizer },
    ref,
    tx,
  )
}

test final_claim_does_not_count_the_same_output_twice() {
  let (datum, ref, original) = fixture([], supplier)
  expect [old_input] = original.inputs
  let closed = VaultDatum {
    ..datum,
    active: None,
    closed: True,
    closing_balance: 10_000_000,
  }
  let own = Output { ..old_input.output, datum: InlineDatum(closed) }
  let payout = Output {
    address: address.from_verification_key(organizer),
    value: assets.from_lovelace(8_000_000),
    datum: NoDatum,
    reference_script: None,
  }
  let tx = Transaction {
    ..transaction.placeholder,
    inputs: [transaction.Input { output_reference: ref, output: own }],
    outputs: [payout],
    extra_signatories: [organizer],
  }
  !expense_vault.campaign.spend(
    campaign_id,
    organizer,
    Some(closed),
    Claim { donor: organizer },
    ref,
    tx,
  )
}

test rejected_expense_can_close_after_deadline_only_when_majority_is_impossible() {
  let no_votes = [
    Ballot {
      voter: #"01010101010101010101010101010101010101010101010101010101",
      support: False,
    },
    Ballot {
      voter: #"02020202020202020202020202020202020202020202020202020202",
      support: False,
    },
  ]
  let (datum, ref, original) = fixture(no_votes, supplier)
  expect [old_input] = original.inputs
  let next = Output {
    ..old_input.output,
    datum: InlineDatum(VaultDatum { ..datum, active: None }),
  }
  let tx = Transaction {
    ..original,
    outputs: [next],
    validity_range: interval.between(600, 700),
  }
  expense_vault.campaign.spend(
    campaign_id,
    organizer,
    Some(datum),
    Reject,
    ref,
    tx,
  ) && !expense_vault.campaign.spend(
    campaign_id,
    organizer,
    Some(datum),
    Reject,
    ref,
    Transaction { ..tx, validity_range: interval.between(100, 200) },
  )
}
