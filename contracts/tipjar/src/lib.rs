#![no_std]
use soroban_sdk::{contract, contractimpl, contracttype, Address, Env};

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Config {
    pub admin: Address,
    pub operator: Address,
    pub paused: bool,
}

#[contracttype]
enum Key {
    Config,
}

#[contract]
pub struct TipJar;

#[contractimpl]
impl TipJar {
    pub fn __constructor(env: Env, admin: Address, operator: Address) {
        let config = Config {
            admin,
            operator,
            paused: false,
        };
        env.storage().instance().set(&Key::Config, &config);
    }

    pub fn get_config(env: Env) -> Config {
        env.storage().instance().get(&Key::Config).unwrap()
    }
}

#[cfg(test)]
mod test;
