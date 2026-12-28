use super::*;
use crate::RELINK_DELAY;
use soroban_sdk::testutils::{MockAuth, MockAuthInvoke};
use soroban_sdk::IntoVal;

/// Lets only these addresses sign a call of `function(github_id, wallet)`.
fn sign_only(s: &Setup, signers: &[&Address], function: &str, github_id: u64, wallet: &Address) {
    let invoke = MockAuthInvoke {
        contract: &s.jar.address,
        fn_name: function,
        args: (github_id, wallet).into_val(&s.env),
        sub_invokes: &[],
    };
    let auths: std::vec::Vec<_> = signers
        .iter()
        .map(|address| MockAuth {
            address,
            invoke: &invoke,
        })
        .collect();
    s.env.mock_auths(&auths);
}

#[test]
fn linking_needs_both_the_operator_and_the_wallet() {
    let s = setup();
    let wallet = Address::generate(&s.env);
    for alone in [&s.operator, &wallet] {
        sign_only(&s, &[alone], "link_wallet", TUNDE, &wallet);
        assert!(s.jar.try_link_wallet(&TUNDE, &wallet).is_err());
        assert_eq!(s.jar.get_wallet(&TUNDE), None);
    }
    sign_only(&s, &[&s.operator, &wallet], "link_wallet", TUNDE, &wallet);
    s.jar.link_wallet(&TUNDE, &wallet);
    assert_eq!(s.jar.get_wallet(&TUNDE), Some(wallet.clone()));

    s.env.mock_all_auths();
    let other = Address::generate(&s.env);
    assert_eq!(
        outcome(s.jar.try_link_wallet(&TUNDE, &other)),
        Err(Error::WalletExists)
    );
    assert_eq!(s.jar.get_wallet(&TUNDE), Some(wallet));
}

#[test]
fn changing_needs_both_the_current_and_the_new_wallet() {
    let s = setup();
    let new = Address::generate(&s.env);
    assert_eq!(
        outcome(s.jar.try_change_wallet(&TUNDE, &new)),
        Err(Error::WalletMissing)
    );
    let old = s.link(TUNDE);
    for signers in [[&old, &s.operator], [&new, &s.operator]] {
        sign_only(&s, &signers, "change_wallet", TUNDE, &new);
        assert!(s.jar.try_change_wallet(&TUNDE, &new).is_err());
    }
    sign_only(&s, &[&old, &new], "change_wallet", TUNDE, &new);
    s.jar.change_wallet(&TUNDE, &new);
    assert_eq!(s.jar.get_wallet(&TUNDE), Some(new));
}

#[test]
fn a_relink_needs_both_the_operator_and_the_new_wallet() {
    let s = setup();
    let new = Address::generate(&s.env);
    assert_eq!(
        outcome(s.jar.try_request_relink(&TUNDE, &new)),
        Err(Error::WalletMissing)
    );
    s.link(TUNDE);
    for alone in [&s.operator, &new] {
        sign_only(&s, &[alone], "request_relink", TUNDE, &new);
        assert!(s.jar.try_request_relink(&TUNDE, &new).is_err());
    }
    sign_only(&s, &[&s.operator, &new], "request_relink", TUNDE, &new);
    s.jar.request_relink(&TUNDE, &new);
    let relink = s.jar.get_relink(&TUNDE).unwrap();
    assert_eq!(
        (relink.new_wallet, relink.ready_at),
        (new, START + 48 * 3_600)
    );
}

#[test]
fn a_relink_takes_48_hours_and_freezes_payouts() {
    let s = setup();
    s.open(200, None, None);
    s.send(&[(1, TUNDE, 20)]).unwrap();
    let old = s.link(TUNDE);
    let new = Address::generate(&s.env);
    assert_eq!(
        outcome(s.jar.try_finish_relink(&TUNDE)),
        Err(Error::RelinkNotReady)
    );
    s.jar.request_relink(&TUNDE, &new);
    assert_eq!(
        outcome(s.jar.try_request_relink(&TUNDE, &new)),
        Err(Error::RelinkPending)
    );
    let ids = vec![&s.env, s.id(1)];
    assert_eq!(outcome(s.jar.try_claim(&ids)), Err(Error::RelinkPending));
    s.send(&[(2, TUNDE, 20)]).unwrap();
    assert_eq!(s.status(2), Status::Held);

    s.wait(RELINK_DELAY - 1);
    assert_eq!(
        outcome(s.jar.try_finish_relink(&TUNDE)),
        Err(Error::RelinkNotReady)
    );
    s.wait(1);
    s.env.set_auths(&[]);
    s.jar.finish_relink(&TUNDE);
    s.jar.claim(&vec![&s.env, s.id(1), s.id(2)]);
    assert_eq!((s.balance(&old), s.balance(&new)), (0, 40));
}

#[test]
fn the_current_wallet_can_cancel_a_relink() {
    let s = setup();
    assert_eq!(
        outcome(s.jar.try_cancel_relink(&TUNDE)),
        Err(Error::WalletMissing)
    );
    let old = s.link(TUNDE);
    assert_eq!(
        outcome(s.jar.try_cancel_relink(&TUNDE)),
        Err(Error::RelinkNotReady)
    );
    s.jar.request_relink(&TUNDE, &Address::generate(&s.env));
    s.env.set_auths(&[]);
    assert!(s.jar.try_cancel_relink(&TUNDE).is_err());
    s.env.mock_all_auths();
    s.jar.cancel_relink(&TUNDE);
    assert_eq!(s.signer(), old);

    s.wait(RELINK_DELAY);
    assert_eq!(
        outcome(s.jar.try_finish_relink(&TUNDE)),
        Err(Error::RelinkNotReady)
    );
    assert_eq!(s.jar.get_wallet(&TUNDE), Some(old));
}

#[test]
fn an_immediate_change_drops_a_pending_relink() {
    let s = setup();
    s.link(TUNDE);
    s.jar.request_relink(&TUNDE, &Address::generate(&s.env));
    let new = Address::generate(&s.env);
    s.jar.change_wallet(&TUNDE, &new);
    s.wait(RELINK_DELAY);
    assert_eq!(
        outcome(s.jar.try_finish_relink(&TUNDE)),
        Err(Error::RelinkNotReady)
    );
    assert_eq!(s.jar.get_wallet(&TUNDE), Some(new));
    assert_eq!(s.jar.get_relink(&TUNDE), None);
}
