use super::*;
use crate::{RELINK_DELAY, TIP_LIFETIME};

#[test]
fn the_constructor_sets_roles_and_starts_unpaused() {
    let s = setup();
    assert_eq!(
        s.jar.get_config(),
        Config {
            admin: s.admin.clone(),
            operator: s.operator.clone(),
            paused: false
        }
    );
}

#[test]
fn only_the_admin_can_configure() {
    let s = setup();
    let other = Address::generate(&s.env);
    s.jar.set_paused(&true);
    assert_eq!(s.signer(), s.admin);
    s.jar.set_paused(&false);
    s.jar.set_token(&s.token, &true, &1, &2, &3);
    assert_eq!(s.signer(), s.admin);
    s.jar.set_operator(&other);
    assert_eq!(s.signer(), s.admin);
    s.jar.set_admin(&other);
    assert_eq!(s.signer(), s.admin);
    // The new admin has replaced the old one.
    s.jar.set_paused(&false);
    assert_eq!(s.signer(), other);

    let before = (s.jar.get_config(), s.jar.get_token(&s.token));
    s.env.set_auths(&[]);
    assert!(s.jar.try_set_paused(&true).is_err());
    assert!(s.jar.try_set_token(&s.token, &false, &1, &2, &3).is_err());
    assert!(s.jar.try_set_operator(&s.operator).is_err());
    assert!(s.jar.try_set_admin(&s.admin).is_err());
    assert_eq!((s.jar.get_config(), s.jar.get_token(&s.token)), before);
}

#[test]
fn a_replaced_operator_can_no_longer_spend() {
    let s = setup();
    s.open(200, None, None);
    let new = Address::generate(&s.env);
    s.jar.set_operator(&new);
    s.send(&[(1, TUNDE, 10)]).unwrap();
    assert_eq!(s.signer(), new);
}

#[test]
fn token_limits_must_make_sense_and_keep_the_escrow_count() {
    let s = setup();
    s.open(200, None, None);
    s.send(&[(1, TUNDE, 50)]).unwrap();
    for (min, max, cap) in [(0, 10, 10), (-1, 10, 10), (11, 10, 10), (1, 10, -1)] {
        assert_eq!(
            outcome(s.jar.try_set_token(&s.token, &true, &min, &max, &cap)),
            Err(Error::AmountInvalid)
        );
    }
    s.jar.set_token(&s.token, &false, &1, &10, &0);
    assert_eq!(
        s.jar.get_token(&s.token),
        Some(Token {
            enabled: false,
            min_tip: 1,
            max_tip: 10,
            escrow_cap: 0,
            escrowed: 50
        })
    );
    assert_eq!(s.jar.get_token(&asset(&s.env)), None);
}

#[test]
fn a_pause_stops_new_tips_and_tabs_but_never_an_exit() {
    let s = setup();
    s.open(200, None, None);
    s.send(&[(1, TUNDE, 10), (2, KOFI, 10)]).unwrap();
    let old = s.link(ADA);
    s.jar.set_paused(&true);
    // Delisting the token must not trap anyone either.
    s.jar.set_token(&s.token, &false, &MIN, &MAX, &0);

    let until = s.ledger_in(30);
    let other = Address::generate(&s.env);
    assert_eq!(s.send(&[(3, TUNDE, 10)]), Err(Error::Paused));
    assert_eq!(
        outcome(
            s.jar
                .try_tip(&s.owner, &s.id(3), &TUNDE, &s.token, &10, &None)
        ),
        Err(Error::Paused)
    );
    assert_eq!(
        outcome(
            s.jar
                .try_open_tab(&other, &MINA, &s.token, &10, &None, &None, &until)
        ),
        Err(Error::Paused)
    );

    let wallet = s.link(TUNDE);
    s.jar.claim(&vec![&s.env, s.id(1)]);
    assert_eq!(s.balance(&wallet), 10);
    s.jar.request_relink(&ADA, &other);
    s.jar.cancel_relink(&ADA);
    s.jar.request_relink(&ADA, &other);
    s.wait(RELINK_DELAY);
    s.jar.finish_relink(&ADA);
    s.jar.change_wallet(&ADA, &old);
    s.jar
        .set_limits(&s.owner, &s.token, &5, &None, &None, &until);
    s.jar.close_tab(&s.owner, &s.token);
    assert_eq!(s.allowance(), 0);
    s.wait(TIP_LIFETIME);
    s.jar.refund(&s.id(2));
    assert_eq!(s.balance(&s.owner), FUNDS - 10);
}
