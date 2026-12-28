use crate::{Config, TipJar, TipJarClient};
use soroban_sdk::{testutils::Address as _, Address, Env};

#[test]
fn constructor_sets_roles_and_starts_unpaused() {
    let env = Env::default();
    let admin = Address::generate(&env);
    let operator = Address::generate(&env);
    let id = env.register(TipJar, (&admin, &operator));

    assert_eq!(
        TipJarClient::new(&env, &id).get_config(),
        Config {
            admin,
            operator,
            paused: false
        }
    );
}
