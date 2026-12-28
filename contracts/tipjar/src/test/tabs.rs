use super::*;
use soroban_sdk::testutils::{storage::Persistent as _, MockAuth, MockAuthInvoke};
use soroban_sdk::IntoVal;

#[test]
fn one_owner_signature_opens_a_tab_and_sets_the_allowance() {
    let s = setup();
    let until = s.ledger_in(30);
    let args = (
        &s.owner,
        MINA,
        &s.token,
        200i128,
        Some(20i128),
        Some(60i128),
        until,
    )
        .into_val(&s.env);
    // One authorisation entry, with the token approval nested inside it.
    s.env.mock_auths(&[MockAuth {
        address: &s.owner,
        invoke: &MockAuthInvoke {
            contract: &s.jar.address,
            fn_name: "open_tab",
            args,
            sub_invokes: &[MockAuthInvoke {
                contract: &s.token,
                fn_name: "approve",
                args: (&s.owner, &s.jar.address, 200i128, until).into_val(&s.env),
                sub_invokes: &[],
            }],
        },
    }]);
    s.jar.open_tab(
        &s.owner,
        &MINA,
        &s.token,
        &200,
        &Some(20),
        &Some(60),
        &until,
    );

    assert_eq!(s.allowance(), 200);
    assert_eq!(
        s.tab(),
        Tab {
            github_id: MINA,
            remaining: 200,
            per_tip_cap: Some(20),
            daily_cap: Some(60),
            day: START / DAY,
            day_spent: 0,
            live_until_ledger: until,
        }
    );
}

#[test]
fn only_the_owner_can_open_change_or_close_a_tab() {
    let s = setup();
    s.open(200, None, None);
    assert_eq!(s.signer(), s.owner);
    let until = s.ledger_in(30);
    s.jar
        .set_limits(&s.owner, &s.token, &300, &None, &None, &until);
    assert_eq!(s.signer(), s.owner);

    s.env.set_auths(&[]);
    let (jar, owner, token) = (&s.jar, &s.owner, &s.token);
    let other = asset(&s.env);
    assert!(jar
        .try_open_tab(owner, &MINA, &other, &1, &None, &None, &until)
        .is_err());
    assert!(jar
        .try_set_limits(owner, token, &900, &None, &None, &until)
        .is_err());
    assert!(jar.try_close_tab(owner, token).is_err());
    assert_eq!(s.tab().remaining, 300);

    s.env.mock_all_auths();
    s.jar.close_tab(&s.owner, &s.token);
    assert_eq!(s.signer(), s.owner);
}

#[test]
fn a_second_tab_needs_the_first_to_be_closed_or_expired() {
    let s = setup();
    s.open(200, None, None);
    let reopen = || {
        outcome(s.jar.try_open_tab(
            &s.owner,
            &MINA,
            &s.token,
            &50,
            &None,
            &None,
            &s.ledger_in(30),
        ))
    };
    assert_eq!(reopen(), Err(Error::TabExists));

    let last = s.tab().live_until_ledger;
    s.env.ledger().set_sequence_number(last);
    assert_eq!(reopen(), Err(Error::TabExists));
    s.env.ledger().set_sequence_number(last + 1);
    assert_eq!(reopen(), Ok(()));
    s.jar.close_tab(&s.owner, &s.token);
    assert_eq!(reopen(), Ok(()));
    assert_eq!(s.tab().remaining, 50);
}

#[test]
fn a_tab_needs_a_listed_token_positive_limits_and_a_future_end() {
    let s = setup();
    let until = s.ledger_in(30);
    let open = |token: &Address, budget, per_tip, daily, until| {
        outcome(
            s.jar
                .try_open_tab(&s.owner, &MINA, token, &budget, &per_tip, &daily, &until),
        )
    };
    let lookalike = asset(&s.env);
    assert_eq!(
        open(&lookalike, 200, None, None, until),
        Err(Error::TokenNotAllowed)
    );
    for (budget, per_tip, daily) in [
        (0, None, None),
        (-1, None, None),
        (200, Some(0), None),
        (200, None, Some(0)),
        (200, Some(-1), Some(-1)),
    ] {
        assert_eq!(
            open(&s.token, budget, per_tip, daily, until),
            Err(Error::AmountInvalid)
        );
        s.open(200, None, None);
        assert_eq!(
            outcome(
                s.jar
                    .try_set_limits(&s.owner, &s.token, &budget, &per_tip, &daily, &until)
            ),
            Err(Error::AmountInvalid)
        );
        s.jar.close_tab(&s.owner, &s.token);
    }
    assert_eq!(
        open(&s.token, 200, None, None, START_LEDGER - 1),
        Err(Error::TabExpired)
    );
    assert_eq!(open(&s.token, 200, None, None, START_LEDGER), Ok(()));
}

#[test]
fn the_next_tip_obeys_raised_lowered_and_removed_limits() {
    let s = setup();
    s.open(200, Some(20), None);
    let until = s.ledger_in(7);
    let limit = |budget, per_tip, daily| {
        s.jar
            .set_limits(&s.owner, &s.token, &budget, &per_tip, &daily, &until)
    };
    assert_eq!(s.send(&[(1, TUNDE, 21)]), Err(Error::AbovePerTipCap));
    limit(200, Some(30), None);
    assert_eq!(s.send(&[(1, TUNDE, 30)]), Ok(()));
    limit(200, Some(15), None);
    assert_eq!(s.send(&[(2, TUNDE, 16)]), Err(Error::AbovePerTipCap));
    limit(200, None, None);
    assert_eq!(s.send(&[(2, TUNDE, 200)]), Ok(()));

    // The budget is what may be spent from now on, and the approval always matches it.
    assert_eq!((s.tab().remaining, s.allowance()), (0, 0));
    limit(40, None, None);
    assert_eq!((s.tab().remaining, s.allowance()), (40, 40));
    assert_eq!(s.tab().live_until_ledger, until);
    assert_eq!(s.send(&[(3, TUNDE, 41)]), Err(Error::AboveBudget));
    assert_eq!(s.send(&[(3, TUNDE, 40)]), Ok(()));
}

#[test]
fn changing_limits_keeps_what_was_spent_today() {
    let s = setup();
    s.open(200, None, Some(60));
    assert_eq!(s.send(&[(1, TUNDE, 50)]), Ok(()));
    s.jar
        .set_limits(&s.owner, &s.token, &200, &None, &Some(60), &s.ledger_in(30));
    assert_eq!(s.tab().day_spent, 50);
    assert_eq!(s.send(&[(2, TUNDE, 11)]), Err(Error::AboveDailyCap));

    // A cap lowered below what was already spent blocks everything until tomorrow.
    s.jar
        .set_limits(&s.owner, &s.token, &200, &None, &Some(20), &s.ledger_in(30));
    assert_eq!(s.send(&[(2, TUNDE, 10)]), Err(Error::AboveDailyCap));
    s.wait(DAY);
    assert_eq!(s.send(&[(2, TUNDE, 20)]), Ok(()));
}

#[test]
fn limits_need_a_live_tab() {
    let s = setup();
    let set = |until| {
        outcome(
            s.jar
                .try_set_limits(&s.owner, &s.token, &50, &None, &None, &until),
        )
    };
    assert_eq!(set(s.ledger_in(30)), Err(Error::TabMissing));
    s.open(200, None, None);
    assert_eq!(set(START_LEDGER - 1), Err(Error::TabExpired));
    s.env
        .ledger()
        .set_sequence_number(s.tab().live_until_ledger + 1);
    assert_eq!(set(s.ledger_in(30)), Err(Error::TabExpired));
}

#[test]
fn closing_clears_the_allowance_and_stops_tips() {
    let s = setup();
    s.open(200, None, None);
    s.jar.close_tab(&s.owner, &s.token);
    assert_eq!(s.allowance(), 0);
    assert_eq!(s.jar.get_tab(&s.owner, &s.token), None);
    assert_eq!(s.send(&[(1, TUNDE, 10)]), Err(Error::TabMissing));
    assert_eq!(
        outcome(s.jar.try_close_tab(&s.owner, &s.token)),
        Err(Error::TabMissing)
    );
}

/// A signature covers the arguments of nested calls, and a transaction lands some ledgers after it
/// was signed. So no nested argument may depend on the ledger.
#[test]
fn a_signature_to_close_still_works_in_a_later_ledger() {
    let s = setup();
    s.open(200, None, None);
    s.env.mock_auths(&[MockAuth {
        address: &s.owner,
        invoke: &MockAuthInvoke {
            contract: &s.jar.address,
            fn_name: "close_tab",
            args: (&s.owner, &s.token).into_val(&s.env),
            sub_invokes: &[MockAuthInvoke {
                contract: &s.token,
                fn_name: "approve",
                args: (&s.owner, &s.jar.address, 0i128, 0u32).into_val(&s.env),
                sub_invokes: &[],
            }],
        },
    }]);
    s.wait(60);
    s.jar.close_tab(&s.owner, &s.token);
    assert_eq!(s.allowance(), 0);
}

#[test]
fn a_tab_works_through_its_last_ledger() {
    let s = setup();
    s.open(200, None, None);
    let last = s.tab().live_until_ledger;
    s.env.ledger().set_sequence_number(last);
    assert_eq!(s.send(&[(1, TUNDE, 10)]), Ok(()));
    s.env.ledger().set_sequence_number(last + 1);
    assert_eq!(s.send(&[(2, TUNDE, 10)]), Err(Error::TabExpired));
}

#[test]
fn an_approval_revoked_with_another_tool_stops_tips() {
    let s = setup();
    s.open(200, None, None);
    s.tokens()
        .approve(&s.owner, &s.jar.address, &0, &START_LEDGER);
    let legs = s.legs(&[(1, TUNDE, 10)]);
    assert!(s
        .jar
        .try_tip_from_tab(&s.owner, &MINA, &s.token, &legs)
        .is_err());
    assert_eq!(s.jar.get_tip(&s.id(1)), None);
    assert_eq!(s.tab().remaining, 200);
}

#[test]
fn a_wallet_that_is_too_empty_fails_the_tip() {
    let s = setup();
    s.open(200, None, None);
    s.tokens()
        .transfer(&s.owner, Address::generate(&s.env), &(FUNDS - 9));
    let legs = s.legs(&[(1, TUNDE, 10)]);
    assert!(s
        .jar
        .try_tip_from_tab(&s.owner, &MINA, &s.token, &legs)
        .is_err());
    assert_eq!(s.balance(&s.owner), 9);
    assert_eq!(s.tab().remaining, 200);
}

/// Just below, at and just above each cap.
#[test]
fn caps_hold_at_their_boundaries() {
    let max_tip = MAX;
    let cases = [
        (5_000, Some(20), None, 20, Error::AbovePerTipCap),
        (5_000, None, Some(60), 60, Error::AboveDailyCap),
        (200, None, None, 200, Error::AboveBudget),
        (5_000, None, None, max_tip, Error::AboveMaxTip),
    ];
    for (budget, per_tip, daily, cap, error) in cases {
        for amount in [cap - 1, cap] {
            let s = setup();
            s.open(budget, per_tip, daily);
            assert_eq!(s.send(&[(1, TUNDE, amount)]), Ok(()), "{error:?}");
            assert_eq!(s.tab().remaining, budget - amount);
        }
        let s = setup();
        s.open(budget, per_tip, daily);
        assert_eq!(s.send(&[(1, TUNDE, cap + 1)]), Err(error));
        // Splitting the same total between people can't get round it.
        let half = (cap + 1) / 2;
        assert_eq!(
            s.send(&[(1, TUNDE, half), (2, ADA, cap + 1 - half)]),
            Err(error)
        );
        assert_eq!(s.balance(&s.owner), FUNDS);
    }
}

#[test]
fn caps_count_what_was_spent_before() {
    let s = setup();
    s.open(100, Some(50), Some(60));
    assert_eq!(s.send(&[(1, TUNDE, 40)]), Ok(()));
    assert_eq!(s.send(&[(2, TUNDE, 21)]), Err(Error::AboveDailyCap));
    assert_eq!(s.send(&[(2, TUNDE, 20)]), Ok(()));
    assert_eq!(s.tab().day_spent, 60);

    // The daily cap resets at 00:00 UTC, not 24 hours after the first tip.
    s.env.ledger().set_timestamp((START / DAY + 1) * DAY - 1);
    assert_eq!(s.send(&[(3, TUNDE, 10)]), Err(Error::AboveDailyCap));
    s.env.ledger().set_timestamp((START / DAY + 1) * DAY);
    assert_eq!(s.send(&[(3, TUNDE, 41)]), Err(Error::AboveBudget));
    assert_eq!(s.send(&[(3, TUNDE, 40)]), Ok(()));
    assert_eq!((s.tab().day_spent, s.tab().remaining), (40, 0));
}

#[test]
fn entries_outlive_the_escrow_period() {
    let s = setup();
    s.open(200, None, None);
    s.link(ADA);
    s.send(&[(1, TUNDE, 10)]).unwrap();
    // On testnet a new entry lives for only 7 days, so the contract has to extend it.
    s.env.as_contract(&s.jar.address, || {
        let storage = s.env.storage().persistent();
        for key in [
            Key::Tip(s.id(1)),
            Key::Wallet(ADA),
            Key::Token(s.token.clone()),
            Key::Tab(s.owner.clone(), s.token.clone()),
        ] {
            assert!(storage.get_ttl(&key) >= 90 * LEDGERS_PER_DAY);
        }
    });
}
