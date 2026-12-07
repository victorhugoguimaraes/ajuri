use aiken/collection/list
use aiken/interval
use aiken/primitive/bytearray
use cardano/address
use cardano/assets
use cardano/script_context.{ScriptContext}
use cardano/transaction.{InlineDatum, Output, OutputReference, Transaction}

pub const refund_floor = 2_000_000

pub const state_floor = 2_000_000

pub fn majority(selected: Int, approvals: Int) -> Bool {
  selected >= 3 && selected <= 5 && approvals > selected / 2
}

pub fn spendable(balance: Int, donors: Int, amount: Int) -> Bool {
  donors > 0 && amount > 0 && balance - amount >= donors * refund_floor + state_floor
}

pub fn refundable_share(
  closing_balance: Int,
  donors: Int,
  donated: Int,
  total_donated: Int,
) -> Int {
  let extra = closing_balance - state_floor - donors * refund_floor
  let extra_donated = total_donated - donors * refund_floor
  let weight = donated - refund_floor
  if extra_donated > 0 {
    refund_floor + extra * weight / extra_donated
  } else {
    refund_floor + extra / donors
  }
}

pub fn can_claim(
  donors: List<ByteArray>,
  claimed: List<ByteArray>,
  donor: ByteArray,
) -> Bool {
  list.has(donors, donor) && !list.has(claimed, donor)
}

pub fn valid_panels(first: List<ByteArray>, second: List<ByteArray>) -> Bool {
  let participants = list.concat(first, second)
  and {
    list.length(first) >= 3,
    list.length(first) <= 5,
    list.length(second) >= 3,
    list.length(second) <= 5,
    list.length(list.unique(participants)) == list.length(participants),
  }
}

pub fn accepted(
  first_size: Int,
  first_yes: Int,
  second_size: Int,
  second_yes: Int,
) -> Bool {
  majority(first_size, first_yes) && majority(second_size, second_yes)
}

pub fn vote_allowed(
  first: List<ByteArray>,
  second: List<ByteArray>,
  previous: List<ByteArray>,
  voter: ByteArray,
) -> Bool {
  ( list.has(first, voter) || list.has(second, voter) ) && !list.has(
    previous,
    voter,
  )
}

pub fn replaceable(
  first: List<ByteArray>,
  second: List<ByteArray>,
  previous: List<ByteArray>,
  old: ByteArray,
  replacement: ByteArray,
) -> Bool {
  ( list.has(first, old) || list.has(second, old) ) && !list.has(previous, old) && !list.has(
    first,
    replacement,
  ) && !list.has(second, replacement) && bytearray.length(replacement) > 0
}

pub type Donation {
  donor: ByteArray,
  amount: Int,
}

pub type Ballot {
  voter: ByteArray,
  support: Bool,
}

pub type Expense {
  proof_hash: ByteArray,
  amount: Int,
  recipient: ByteArray,
  first: List<ByteArray>,
  second: List<ByteArray>,
  ballots: List<Ballot>,
  deadline: Int,
}

pub type VaultDatum {
  donations: List<Donation>,
  active: Option<Expense>,
  paid: Int,
  closed: Bool,
  closing_balance: Int,
  claimed: List<ByteArray>,
}

pub type VaultAction {
  Deposit { donor: ByteArray, amount: Int }
  Propose { expense: Expense }
  Vote { voter: ByteArray, support: Bool }
  Replace { old: ByteArray, replacement: ByteArray, new_deadline: Int }
  Pay
  Close
  Claim { donor: ByteArray }
  Reject
}

fn continuing(
  outputs: List<Output>,
  previous: Output,
  datum: VaultDatum,
  lovelace: Int,
) -> Bool {
  expect [next] = list.filter(
    outputs,
    fn(output) { output.address == previous.address },
  )
  expect InlineDatum(data) = next.datum
  expect next_datum: VaultDatum = data
  and {
    next_datum == datum,
    next.value == assets.from_lovelace(lovelace),
    next.reference_script == None,
  }
}

fn paid_to(outputs: List<Output>, recipient: ByteArray, amount: Int) -> Bool {
  list.foldl(
    outputs,
    0,
    fn(output, total) {
      if output.address == address.from_verification_key(recipient) {
        total + assets.lovelace_of(output.value)
      } else {
        total
      }
    },
  ) >= amount
}

fn approvals(expense: Expense, panel: List<ByteArray>) -> Int {
  list.count(
    expense.ballots,
    fn(ballot) { ballot.support && list.has(panel, ballot.voter) },
  )
}

fn possible_approvals(expense: Expense, panel: List<ByteArray>) -> Int {
  let cast = list.count(
    expense.ballots,
    fn(ballot) { list.has(panel, ballot.voter) },
  )
  approvals(expense, panel) + list.length(panel) - cast
}

fn donors(donations: List<Donation>) -> List<ByteArray> {
  list.unique(list.map(donations, fn(donation) { donation.donor }))
}

fn contributed(donations: List<Donation>, donor: ByteArray) -> Int {
  list.foldl(
    donations,
    0,
    fn(donation, total) {
      if donation.donor == donor {
        total + donation.amount
      } else {
        total
      }
    },
  )
}

fn total_contributed(donations: List<Donation>) -> Int {
  list.foldl(donations, 0, fn(donation, total) { total + donation.amount })
}

validator campaign(campaign_id: ByteArray, organizer: ByteArray) {
  spend(
    datum_opt: Option<VaultDatum>,
    action: VaultAction,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect bytearray.length(campaign_id) == 16
    expect Some(datum) = datum_opt
    expect Some(own) = transaction.find_input(tx.inputs, own_ref)
    expect [_] = list.filter(
      tx.inputs,
      fn(input) { input.output.address == own.output.address },
    )
    let balance = assets.lovelace_of(own.output.value)
    expect balance > 0
    let all_donors = donors(datum.donations)
    let donor_count = list.length(all_donors)

    when action is {
      Deposit { donor, amount } -> and {
          !datum.closed,
          amount >= refund_floor || list.has(all_donors, donor) && amount > 0,
          bytearray.length(donor) == 28,
          list.has(tx.extra_signatories, donor),
          continuing(
            tx.outputs,
            own.output,
            VaultDatum {
              ..datum,
              donations: [Donation { donor, amount }, ..datum.donations],
            },
            balance + amount,
          ),
        }
      Propose { expense } -> and {
          !datum.closed,
          list.has(tx.extra_signatories, organizer),
          datum.active == None,
          bytearray.length(expense.proof_hash) == 32,
          bytearray.length(expense.recipient) == 28,
          expense.amount > 0,
          spendable(balance, donor_count, expense.amount),
          expense.ballots == [],
          valid_panels(expense.first, expense.second),
          continuing(
            tx.outputs,
            own.output,
            VaultDatum { ..datum, active: Some(expense) },
            balance,
          ),
        }
      Vote { voter, support } -> {
        expect Some(expense) = datum.active
        let previous = list.map(expense.ballots, fn(ballot) { ballot.voter })
        and {
          !datum.closed,
          list.has(tx.extra_signatories, voter),
          interval.is_entirely_before(tx.validity_range, expense.deadline),
          vote_allowed(expense.first, expense.second, previous, voter),
          continuing(
            tx.outputs,
            own.output,
            VaultDatum {
              ..datum,
              active: Some(
                Expense {
                  ..expense,
                  ballots: [Ballot { voter, support }, ..expense.ballots],
                },
              ),
            },
            balance,
          ),
        }
      }
      Replace { old, replacement, new_deadline } -> {
        expect Some(expense) = datum.active
        let previous = list.map(expense.ballots, fn(ballot) { ballot.voter })
        let first = list.map(
          expense.first,
          fn(person) {
            if person == old {
              replacement
            } else {
              person
            }
          },
        )
        let second = list.map(
          expense.second,
          fn(person) {
            if person == old {
              replacement
            } else {
              person
            }
          },
        )
        and {
          !datum.closed,
          list.has(tx.extra_signatories, organizer),
          interval.is_entirely_after(tx.validity_range, expense.deadline),
          new_deadline > expense.deadline,
          bytearray.length(replacement) == 28,
          replaceable(expense.first, expense.second, previous, old, replacement),
          valid_panels(first, second),
          continuing(
            tx.outputs,
            own.output,
            VaultDatum {
              ..datum,
              active: Some(
                Expense { ..expense, first, second, deadline: new_deadline },
              ),
            },
            balance,
          ),
        }
      }
      Pay -> {
        expect Some(expense) = datum.active
        and {
          !datum.closed,
          list.has(tx.extra_signatories, organizer),
          accepted(
            list.length(expense.first),
            approvals(expense, expense.first),
            list.length(expense.second),
            approvals(expense, expense.second),
          ),
          spendable(balance, donor_count, expense.amount),
          continuing(
            tx.outputs,
            own.output,
            VaultDatum {
              ..datum,
              active: None,
              paid: datum.paid + expense.amount,
            },
            balance - expense.amount,
          ),
          paid_to(tx.outputs, expense.recipient, expense.amount),
        }
      }
      Close -> and {
          !datum.closed,
          datum.active == None,
          donor_count > 0,
          balance >= donor_count * refund_floor + state_floor,
          list.has(tx.extra_signatories, organizer),
          continuing(
            tx.outputs,
            own.output,
            VaultDatum { ..datum, closed: True, closing_balance: balance },
            balance,
          ),
        }
      Claim { donor } -> {
        let is_last = list.length(datum.claimed) + 1 == donor_count
        let amount = if is_last {
          balance - state_floor
        } else {
          refundable_share(
            datum.closing_balance,
            donor_count,
            contributed(datum.donations, donor),
            total_contributed(datum.donations),
          )
        }
        and {
          datum.closed,
          datum.active == None,
          can_claim(all_donors, datum.claimed, donor),
          list.has(tx.extra_signatories, donor),
          amount >= refund_floor,
          paid_to(tx.outputs, donor, amount),
          if is_last {
            !list.any(
              tx.outputs,
              fn(output) { output.address == own.output.address },
            ) && if donor == organizer {
              paid_to(tx.outputs, organizer, amount + state_floor)
            } else {
              paid_to(tx.outputs, organizer, state_floor)
            }
          } else {
            balance - amount >= ( donor_count - list.length(datum.claimed) - 1 ) * refund_floor + state_floor && continuing(
              tx.outputs,
              own.output,
              VaultDatum { ..datum, claimed: [donor, ..datum.claimed] },
              balance - amount,
            )
          },
        }
      }
      Reject -> {
        expect Some(expense) = datum.active
        and {
          !datum.closed,
          list.has(tx.extra_signatories, organizer),
          interval.is_entirely_after(tx.validity_range, expense.deadline),
          !majority(
            list.length(expense.first),
            possible_approvals(expense, expense.first),
          ) || !majority(
            list.length(expense.second),
            possible_approvals(expense, expense.second),
          ),
          continuing(
            tx.outputs,
            own.output,
            VaultDatum { ..datum, active: None },
            balance,
          ),
        }
      }
    }
  }

  else(_ctx: ScriptContext) {
    False
  }
}
