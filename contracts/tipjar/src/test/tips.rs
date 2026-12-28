use super::*;
use crate::{MAX_CLAIMS, TIP_LIFETIME};
use soroban_sdk::testutils::Events as _;
use soroban_sdk::Event;

fn tip(
    s: &Setup,
    nonce: u8,
    amount: i128,
    refund_to: Option<Address>,
) -> Result<BytesN<32>, Error> {
    outcome(s.jar.try_tip(
        &s.owner,
        &s.id(nonce),
        &TUNDE,
        &s.token,
        &amount,
        &refund_to,
    ))
}

#[test]
fn a_normal_build_holds_tips_for_30_days() {
    if cfg!(not(feature = "short-expiry")) {
        assert_eq!(TIP_LIFETIME, 30 * DAY);
    }
}

#[test]
fn a_wallet_tip_reaches_a_linked_wallet() {
    let s = setup();
    let wallet = s.link(TUNDE);
    let id = tip(&s, 1, 50, Some(s.owner.clone())).unwrap();
    assert_eq!(s.signer(), s.owner);
    assert_eq!(
        s.env.events().all().filter_by_contract(&s.jar.address),
        [TipSent {
            id: id.clone(),
            payer: s.owner.clone(),
            receiver: TUNDE,
            token: s.token.clone(),
            amount: 50,
            refund_to: Some(s.owner.clone()),
            created_at: START,
            expires_at: START + TIP_LIFETIME,
            status: Status::Paid,
        }
        .to_xdr(&s.env, &s.jar.address)]
    );
    assert_eq!((s.balance(&wallet), s.escrowed()), (50, 0));
    assert_eq!(s.jar.get_tip(&id).unwrap().status, Status::Paid);
}

#[test]
fn a_wallet_tip_needs_the_payer() {
    let s = setup();
    s.env.set_auths(&[]);
    assert!(s
        .jar
        .try_tip(&s.owner, &s.id(1), &TUNDE, &s.token, &50, &None)
        .is_err());
    assert_eq!(s.balance(&s.owner), FUNDS);
}

#[test]
fn a_nonce_works_once_per_payer() {
    let s = setup();
    let id = tip(&s, 1, 50, None).unwrap();
    assert_eq!(tip(&s, 1, 50, None), Err(Error::DuplicateTip));
    assert_eq!(
        tip(&s, 1, 60, Some(s.owner.clone())),
        Err(Error::DuplicateTip)
    );

    let other = Address::generate(&s.env);
    StellarAssetClient::new(&s.env, &s.token).mint(&other, &100);
    let theirs = s.jar.tip(&other, &s.id(1), &TUNDE, &s.token, &50, &None);
    assert_ne!(id, theirs);
}

#[test]
fn a_wallet_tip_is_checked_like_any_other() {
    let s = setup();
    for amount in [-1, 0, MIN - 1] {
        assert_eq!(tip(&s, 1, amount, None), Err(Error::AmountInvalid));
    }
    assert_eq!(tip(&s, 1, MAX + 1, None), Err(Error::AboveMaxTip));
    assert!(tip(&s, 1, MIN, None).is_ok());
    assert!(tip(&s, 2, MAX, None).is_ok());

    let lookalike = asset(&s.env);
    let refused = s
        .jar
        .try_tip(&s.owner, &s.id(3), &TUNDE, &lookalike, &50, &None);
    assert_eq!(outcome(refused), Err(Error::TokenNotAllowed));
    s.jar.set_token(&s.token, &false, &MIN, &MAX, &ESCROW_CAP);
    assert_eq!(tip(&s, 3, 50, None), Err(Error::TokenNotAllowed));
}

#[test]
fn a_tab_tip_needs_only_the_operator() {
    let s = setup();
    s.open(200, None, None);
    s.send(&[(1, TUNDE, 10)]).unwrap();
    assert_eq!(s.signer(), s.operator);

    s.env.set_auths(&[]);
    let legs = s.legs(&[(2, TUNDE, 10)]);
    assert!(s
        .jar
        .try_tip_from_tab(&s.owner, &MINA, &s.token, &legs)
        .is_err());
    assert_eq!(s.tab().remaining, 190);
}

#[test]
fn a_tab_spends_only_for_the_github_account_its_owner_signed() {
    let s = setup();
    s.open(200, None, None);
    let legs = s.legs(&[(1, TUNDE, 10)]);
    assert_eq!(
        outcome(s.jar.try_tip_from_tab(&s.owner, &ADA, &s.token, &legs)),
        Err(Error::WrongSender)
    );
}

#[test]
fn a_team_tip_pays_everyone_with_one_debit() {
    let s = setup();
    s.open(200, None, None);
    let (tunde, ada) = (s.link(TUNDE), s.link(ADA));
    s.send(&[(1, TUNDE, 34), (2, ADA, 33), (3, KOFI, 33)])
        .unwrap();
    assert_eq!((s.balance(&tunde), s.balance(&ada)), (34, 33));
    assert_eq!(s.status(3), Status::Held);
    assert_eq!((s.escrowed(), s.balance(&s.jar.address)), (33, 33));
    assert_eq!((s.tab().remaining, s.allowance()), (100, 100));
    let held = s.jar.get_tip(&s.id(3)).unwrap();
    assert_eq!(held.refund_to, Some(s.owner.clone()));
    assert_eq!(held.expires_at, START + TIP_LIFETIME);
}

#[test]
fn one_bad_leg_stops_the_whole_team_tip() {
    let s = setup();
    s.open(5_000, None, None);
    let wallet = s.link(TUNDE);
    for (bad, error) in [
        ((3, KOFI, 0), Error::AmountInvalid),
        ((3, KOFI, -5), Error::AmountInvalid),
        ((3, KOFI, MIN - 1), Error::AmountInvalid),
        ((1, KOFI, 10), Error::DuplicateTip),
        ((2, KOFI, 10), Error::DuplicateTip),
        ((3, KOFI, MAX), Error::AboveMaxTip),
        ((3, KOFI, i128::MAX), Error::AboveMaxTip),
    ] {
        assert_eq!(s.send(&[(1, TUNDE, 10), (2, ADA, 10), bad]), Err(error));
        assert_eq!(s.jar.get_tip(&s.id(1)), None);
    }
    assert_eq!((s.balance(&wallet), s.escrowed()), (0, 0));
    assert_eq!((s.balance(&s.owner), s.tab().remaining), (FUNDS, 5_000));
}

#[test]
fn a_team_has_1_to_10_people() {
    let s = setup();
    s.open(5_000, None, None);
    let legs: std::vec::Vec<_> = (1..=11).map(|n| (n, u64::from(n), MIN)).collect();
    assert_eq!(s.send(&[]), Err(Error::TooManyLegs));
    assert_eq!(s.send(&legs), Err(Error::TooManyLegs));
    // The test host also refuses a call that goes over mainnet's resource limits.
    for (_, github_id, _) in &legs[..10] {
        s.link(*github_id);
    }
    assert_eq!(s.send(&legs[..10]), Ok(()));
    assert_eq!(s.tab().remaining, 5_000 - 10 * MIN);
}

#[test]
fn a_tip_id_is_never_free_again() {
    let s = setup();
    s.open(5_000, None, None);
    s.link(ADA);
    s.send(&[(1, ADA, 10), (2, TUNDE, 10), (3, KOFI, 10)])
        .unwrap();
    s.link(TUNDE);
    s.jar.claim(&vec![&s.env, s.id(2)]);
    s.wait(TIP_LIFETIME);
    s.jar.refund(&s.id(3));
    for (n, status) in [(1, Status::Paid), (2, Status::Paid), (3, Status::Refunded)] {
        assert_eq!(s.status(n), status);
        // The Tab is closed to a repeat even for another person and amount.
        s.jar
            .set_limits(&s.owner, &s.token, &100, &None, &None, &s.ledger_in(30));
        assert_eq!(s.send(&[(n, KOFI, 20)]), Err(Error::DuplicateTip));
    }
}

#[test]
fn escrow_stops_at_its_cap() {
    let s = setup();
    s.jar.set_token(&s.token, &true, &MIN, &MAX, &100);
    s.open(5_000, None, None);
    s.send(&[(1, TUNDE, 80)]).unwrap();
    assert_eq!(s.send(&[(2, TUNDE, 21)]), Err(Error::EscrowFull));
    assert_eq!(
        s.send(&[(2, TUNDE, 10), (3, KOFI, 11)]),
        Err(Error::EscrowFull)
    );
    assert_eq!(s.balance(&s.jar.address), 80);
    // A tip that is paid at once needs no room.
    s.link(ADA);
    assert_eq!(s.send(&[(2, ADA, 500)]), Ok(()));
    assert_eq!(s.send(&[(3, TUNDE, 20)]), Ok(()));
    assert_eq!(s.escrowed(), 100);
}

#[test]
fn a_wallet_without_a_trustline_leaves_the_tip_held() {
    let s = setup();
    s.open(200, None, None);
    let wallet = account(&s.env, 7, 10 * XLM);
    s.jar.link_wallet(&TUNDE, &wallet);
    s.send(&[(1, TUNDE, 50)]).unwrap();
    assert_eq!((s.status(1), s.escrowed()), (Status::Held, 50));

    // A claim says no until the wallet can take the money, and changes nothing.
    let ids = vec![&s.env, s.id(1)];
    assert!(s.jar.try_claim(&ids).is_err());
    assert_eq!((s.status(1), s.escrowed()), (Status::Held, 50));
    StellarAssetClient::new(&s.env, &s.token).trust(&wallet);
    s.jar.claim(&ids);
    assert_eq!((s.status(1), s.balance(&wallet)), (Status::Paid, 50));
    s.send(&[(2, TUNDE, 50)]).unwrap();
    assert_eq!((s.status(2), s.balance(&wallet)), (Status::Paid, 100));
}

#[test]
fn a_frozen_wallet_or_missing_account_leaves_the_tip_held() {
    let s = setup();
    s.open(200, None, None);
    s.jar.link_wallet(&TUNDE, &account_address(&s.env, 8));
    s.send(&[(1, TUNDE, 50)]).unwrap();
    assert_eq!(s.status(1), Status::Held);

    let token = revocable_asset(&s.env);
    s.jar.set_token(&token, &true, &MIN, &MAX, &ESCROW_CAP);
    let asset = StellarAssetClient::new(&s.env, &token);
    asset.mint(&s.owner, &100);
    let frozen = s.link(ADA);
    asset.set_authorized(&frozen, &false);
    let id = s.jar.tip(&s.owner, &s.id(9), &ADA, &token, &50, &None);
    assert_eq!(s.jar.get_tip(&id).unwrap().status, Status::Held);
}

#[test]
fn xlm_opens_a_missing_account_only_when_the_tip_covers_its_reserve() {
    let s = setup();
    let xlm = native(&s.env);
    let whole = i128::from(XLM);
    s.jar
        .set_token(&xlm, &true, &1, &(100 * whole), &(100 * whole));
    let payer = account(&s.env, 1, 100 * XLM);
    let wallet = account_address(&s.env, 9);
    s.jar.link_wallet(&TUNDE, &wallet);

    let pay = |nonce, amount: i128| {
        let id = s
            .jar
            .tip(&payer, &s.id(nonce), &TUNDE, &xlm, &amount, &None);
        s.jar.get_tip(&id).unwrap().status
    };
    // Two base reserves make one XLM.
    assert_eq!(pay(1, whole - 1), Status::Held);
    assert_eq!(pay(2, whole), Status::Paid);
    assert_eq!(pay(3, 1), Status::Paid);
    assert_eq!(TokenClient::new(&s.env, &xlm).balance(&wallet), whole + 1);
    assert_eq!(s.jar.get_token(&xlm).unwrap().escrowed, whole - 1);
}

#[test]
fn anyone_can_claim_but_only_to_the_linked_wallet() {
    let s = setup();
    s.open(200, None, None);
    s.send(&[(1, TUNDE, 20), (2, TUNDE, 30), (3, KOFI, 40)])
        .unwrap();
    let ids = vec![&s.env, s.id(1), s.id(2)];
    assert_eq!(outcome(s.jar.try_claim(&ids)), Err(Error::WalletMissing));

    let wallet = s.link(TUNDE);
    s.env.set_auths(&[]);
    s.jar.claim(&ids);
    let claimed = |n, amount| {
        TipClaimed {
            id: s.id(n),
            receiver: TUNDE,
            wallet: wallet.clone(),
            token: s.token.clone(),
            amount,
        }
        .to_xdr(&s.env, &s.jar.address)
    };
    assert_eq!(
        s.env.events().all().filter_by_contract(&s.jar.address),
        [claimed(1, 20), claimed(2, 30)]
    );
    assert_eq!((s.balance(&wallet), s.escrowed()), (50, 40));
    assert_eq!(outcome(s.jar.try_claim(&ids)), Err(Error::NotHeld));
}

#[test]
fn a_claim_covers_several_currencies_and_up_to_20_tips() {
    let s = setup();
    let other = asset(&s.env);
    s.jar.set_token(&other, &true, &MIN, &MAX, &ESCROW_CAP);
    StellarAssetClient::new(&s.env, &other).mint(&s.owner, &FUNDS);
    let mut ids = vec![&s.env];
    for n in 0..=MAX_CLAIMS {
        let token = if n % 2 == 0 { &s.token } else { &other };
        ids.push_back(
            s.jar
                .tip(&s.owner, &s.id(n as u8), &TUNDE, token, &10, &None),
        );
    }
    let wallet = s.link(TUNDE);
    assert_eq!(outcome(s.jar.try_claim(&ids)), Err(Error::TooManyLegs));
    ids.pop_back();
    s.jar.claim(&ids);
    assert_eq!(s.balance(&wallet), 100);
    assert_eq!(TokenClient::new(&s.env, &other).balance(&wallet), 100);
}

#[test]
fn a_claim_that_repeats_or_invents_a_tip_pays_nothing() {
    let s = setup();
    s.open(200, None, None);
    s.send(&[(1, TUNDE, 20), (2, KOFI, 20)]).unwrap();
    let wallet = s.link(TUNDE);
    for ids in [
        vec![&s.env, s.id(1), s.id(1)],
        vec![&s.env, s.id(1), s.id(99)],
    ] {
        assert_eq!(outcome(s.jar.try_claim(&ids)), Err(Error::NotHeld));
    }
    assert_eq!((s.balance(&wallet), s.escrowed()), (0, 40));
}

#[test]
fn a_refund_waits_for_expiry_and_goes_to_the_recorded_address() {
    let s = setup();
    let refund_to = Address::generate(&s.env);
    let id = tip(&s, 1, 50, Some(refund_to.clone())).unwrap();
    s.wait(TIP_LIFETIME - 1);
    assert_eq!(outcome(s.jar.try_refund(&id)), Err(Error::NotExpired));
    s.wait(1);
    // Nobody has to sign.
    s.env.set_auths(&[]);
    s.jar.refund(&id);
    assert_eq!(
        s.env.events().all().filter_by_contract(&s.jar.address),
        [TipRefunded {
            id: id.clone(),
            refund_to: refund_to.clone(),
            token: s.token.clone(),
            amount: 50,
        }
        .to_xdr(&s.env, &s.jar.address)]
    );
    assert_eq!((s.balance(&refund_to), s.escrowed()), (50, 0));
    assert_eq!(s.jar.get_tip(&id).unwrap().status, Status::Refunded);
    assert_eq!(outcome(s.jar.try_refund(&id)), Err(Error::NotHeld));
    assert_eq!(outcome(s.jar.try_refund(&s.id(9))), Err(Error::NotHeld));
}

#[test]
fn an_expired_tip_can_be_claimed_until_it_is_refunded() {
    let s = setup();
    let unaddressed = tip(&s, 1, 50, None).unwrap();
    let late = tip(&s, 2, 50, Some(s.owner.clone())).unwrap();
    let refunded = tip(&s, 3, 50, Some(s.owner.clone())).unwrap();
    s.wait(10 * TIP_LIFETIME);
    assert_eq!(
        outcome(s.jar.try_refund(&unaddressed)),
        Err(Error::NoRefundAddress)
    );
    s.jar.refund(&refunded);
    let wallet = s.link(TUNDE);
    s.jar.claim(&vec![&s.env, unaddressed, late]);
    assert_eq!(s.balance(&wallet), 100);
    assert_eq!(
        outcome(s.jar.try_claim(&vec![&s.env, refunded])),
        Err(Error::NotHeld)
    );
}

#[test]
fn a_token_that_fails_undoes_the_whole_call() {
    let mut s = setup();
    // Circle can freeze a balance of USDC or EURC, and so can this issuer.
    s.token = revocable_asset(&s.env);
    s.jar.set_token(&s.token, &true, &MIN, &MAX, &ESCROW_CAP);
    StellarAssetClient::new(&s.env, &s.token).mint(&s.owner, &FUNDS);
    s.open(200, None, None);
    s.send(&[(1, TUNDE, 50), (2, KOFI, 50)]).unwrap();
    s.link(TUNDE);
    let before = (s.tab(), s.escrowed(), s.balance(&s.owner));
    StellarAssetClient::new(&s.env, &s.token).set_authorized(&s.jar.address, &false);
    assert!(s.jar.try_claim(&vec![&s.env, s.id(1)]).is_err());
    assert!(s
        .jar
        .try_tip(&s.owner, &s.id(3), &KOFI, &s.token, &10, &None)
        .is_err());
    let legs = s.legs(&[(3, KOFI, 10)]);
    assert!(s
        .jar
        .try_tip_from_tab(&s.owner, &MINA, &s.token, &legs)
        .is_err());
    s.wait(TIP_LIFETIME);
    assert!(s.jar.try_refund(&s.id(2)).is_err());
    assert_eq!((s.tab(), s.escrowed(), s.balance(&s.owner)), before);
    assert_eq!((s.status(1), s.status(2)), (Status::Held, Status::Held));

    StellarAssetClient::new(&s.env, &s.token).set_authorized(&s.jar.address, &true);
    s.jar.claim(&vec![&s.env, s.id(1)]);
    s.jar.refund(&s.id(2));
    assert_eq!((s.escrowed(), s.balance(&s.jar.address)), (0, 0));
}

#[test]
fn nobody_can_spend_the_escrow_by_naming_the_contract_as_payer() {
    let s = setup();
    s.open(200, None, None);
    s.send(&[(1, TUNDE, 100)]).unwrap();
    let jar = &s.jar.address;
    s.link(ADA);
    // No signature can stand for the contract, so an attacker has none to give.
    s.env.set_auths(&[]);
    assert!(s
        .jar
        .try_tip(jar, &s.id(2), &ADA, &s.token, &100, &None)
        .is_err());
    let until = s.ledger_in(30);
    assert!(s
        .jar
        .try_open_tab(jar, &MINA, &s.token, &100, &None, &None, &until)
        .is_err());
    assert_eq!((s.escrowed(), s.balance(jar)), (100, 100));
}

#[test]
fn a_tip_refunded_to_the_contract_itself_takes_nothing_from_others() {
    let s = setup();
    let jar = s.jar.address.clone();
    let id = tip(&s, 1, 50, Some(jar.clone())).unwrap();
    s.jar.tip(&s.owner, &s.id(2), &KOFI, &s.token, &70, &None);
    s.wait(TIP_LIFETIME);
    s.jar.refund(&id);
    assert_eq!(outcome(s.jar.try_refund(&id)), Err(Error::NotHeld));
    // Only the sender loses: the 50 stays, and Kofi's 70 is still covered.
    assert_eq!((s.escrowed(), s.balance(&jar)), (70, 120));
}
