//! The tests run against the real Stellar Asset Contract. Payers and linked wallets are contract
//! addresses, which can hold any asset, unless a test is about classic accounts and trustlines.
extern crate std;

mod admin;
mod random;
mod tabs;
mod tips;
mod wallets;

use crate::types::*;
use crate::{TipJar, TipJarClient, DAY, LEDGERS_PER_DAY};
use soroban_sdk::testutils::{Address as _, IssuerFlags, Ledger as _};
use soroban_sdk::token::{StellarAssetClient, TokenClient};
use soroban_sdk::{vec, xdr, Address, BytesN, Env, InvokeError, TryFromVal, Vec};
use std::rc::Rc;

pub const START: u64 = 20_000 * DAY + 3_600;
pub const START_LEDGER: u32 = 1_000_000;
pub const MIN: i128 = 10;
pub const MAX: i128 = 1_000;
pub const ESCROW_CAP: i128 = 5_000;
pub const FUNDS: i128 = 1_000_000;
pub const XLM: i64 = 10_000_000;

pub const MINA: u64 = 101;
pub const TUNDE: u64 = 202;
pub const ADA: u64 = 303;
pub const KOFI: u64 = 404;

pub struct Setup {
    pub env: Env,
    pub jar: TipJarClient<'static>,
    pub admin: Address,
    pub operator: Address,
    /// An issued asset, listed with `MIN`, `MAX` and `ESCROW_CAP`.
    pub token: Address,
    /// Holds `FUNDS` of `token`.
    pub owner: Address,
}

/// Every signature is accepted, so a test that checks who must sign calls `auths` or `mock_auths`.
pub fn setup() -> Setup {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|ledger| {
        ledger.timestamp = START;
        ledger.sequence_number = START_LEDGER;
        ledger.base_reserve = 5_000_000;
        // Mainnet's values, read in December 2026.
        ledger.min_persistent_entry_ttl = 120 * LEDGERS_PER_DAY;
        ledger.min_temp_entry_ttl = LEDGERS_PER_DAY;
        ledger.max_entry_ttl = 180 * LEDGERS_PER_DAY;
    });
    let admin = Address::generate(&env);
    let operator = Address::generate(&env);
    let jar = TipJarClient::new(&env, &env.register(TipJar, (&admin, &operator)));
    let token = asset(&env);
    jar.set_token(&token, &true, &MIN, &MAX, &ESCROW_CAP);
    let owner = Address::generate(&env);
    StellarAssetClient::new(&env, &token).mint(&owner, &FUNDS);
    Setup {
        env,
        jar,
        admin,
        operator,
        token,
        owner,
    }
}

impl Setup {
    pub fn tokens(&self) -> TokenClient<'static> {
        TokenClient::new(&self.env, &self.token)
    }

    pub fn balance(&self, who: &Address) -> i128 {
        self.tokens().balance(who)
    }

    pub fn allowance(&self) -> i128 {
        self.tokens().allowance(&self.owner, &self.jar.address)
    }

    /// A ledger number about `days` from now.
    pub fn ledger_in(&self, days: u32) -> u32 {
        self.env.ledger().sequence() + days * LEDGERS_PER_DAY
    }

    pub fn open(&self, budget: i128, per_tip: Option<i128>, daily: Option<i128>) {
        self.jar.open_tab(
            &self.owner,
            &MINA,
            &self.token,
            &budget,
            &per_tip,
            &daily,
            &self.ledger_in(30),
        );
    }

    pub fn tab(&self) -> Tab {
        self.jar.get_tab(&self.owner, &self.token).unwrap()
    }

    pub fn legs(&self, legs: &[(u8, u64, i128)]) -> Vec<Leg> {
        let mut list = vec![&self.env];
        for (n, receiver, amount) in legs {
            list.push_back(Leg {
                tip_id: self.id(*n),
                receiver: *receiver,
                amount: *amount,
            });
        }
        list
    }

    pub fn id(&self, n: u8) -> BytesN<32> {
        BytesN::from_array(&self.env, &[n; 32])
    }

    /// Sends from the Tab, and returns the contract's error if it refuses.
    pub fn send(&self, legs: &[(u8, u64, i128)]) -> Result<(), Error> {
        outcome(
            self.jar
                .try_tip_from_tab(&self.owner, &MINA, &self.token, &self.legs(legs)),
        )
    }

    pub fn status(&self, n: u8) -> Status {
        self.jar.get_tip(&self.id(n)).unwrap().status
    }

    pub fn escrowed(&self) -> i128 {
        self.jar.get_token(&self.token).unwrap().escrowed
    }

    pub fn link(&self, github_id: u64) -> Address {
        let wallet = Address::generate(&self.env);
        self.jar.link_wallet(&github_id, &wallet);
        wallet
    }

    pub fn wait(&self, seconds: u64) {
        self.env.ledger().with_mut(|ledger| {
            ledger.timestamp += seconds;
            ledger.sequence_number += (seconds / 5) as u32;
        });
    }

    /// The one address whose signature the last call needed.
    pub fn signer(&self) -> Address {
        let auths = self.env.auths();
        assert_eq!(auths.len(), 1, "{auths:?}");
        auths[0].0.clone()
    }
}

type Outcome<T, C> = Result<Result<T, C>, Result<Error, InvokeError>>;

/// Panics when the call failed for a reason that isn't one of this contract's errors.
pub fn outcome<T, C: std::fmt::Debug>(result: Outcome<T, C>) -> Result<T, Error> {
    match result {
        Ok(value) => Ok(value.unwrap()),
        Err(Ok(error)) => Err(error),
        Err(Err(other)) => panic!("not a contract error: {other:?}"),
    }
}

/// An asset from a new issuer.
pub fn asset(env: &Env) -> Address {
    env.register_stellar_asset_contract_v2(Address::generate(env))
        .address()
}

/// An asset whose issuer can freeze balances, as Circle can.
pub fn revocable_asset(env: &Env) -> Address {
    let issued = env.register_stellar_asset_contract_v2(Address::generate(env));
    issued.issuer().set_flag(IssuerFlags::RevocableFlag);
    issued.address()
}

/// XLM's own Stellar Asset Contract.
pub fn native(env: &Env) -> Address {
    let create = xdr::HostFunction::CreateContract(xdr::CreateContractArgs {
        contract_id_preimage: xdr::ContractIdPreimage::Asset(xdr::Asset::Native),
        executable: xdr::ContractExecutable::StellarAsset,
    });
    let address = env.host().invoke_function(create).unwrap();
    Address::try_from_val(env, &address).unwrap()
}

/// The address of a classic account that may not exist yet.
pub fn account_address(env: &Env, seed: u8) -> Address {
    Address::try_from_val(env, &xdr::ScAddress::Account(account_id(seed))).unwrap()
}

/// A classic account with some XLM and no trustlines.
pub fn account(env: &Env, seed: u8, balance: i64) -> Address {
    let key = xdr::LedgerKey::Account(xdr::LedgerKeyAccount {
        account_id: account_id(seed),
    });
    let entry = xdr::LedgerEntry {
        data: xdr::LedgerEntryData::Account(xdr::AccountEntry {
            account_id: account_id(seed),
            balance,
            flags: 0,
            home_domain: Default::default(),
            inflation_dest: None,
            num_sub_entries: 0,
            seq_num: xdr::SequenceNumber(0),
            thresholds: xdr::Thresholds([1; 4]),
            signers: Default::default(),
            ext: xdr::AccountEntryExt::V0,
        }),
        last_modified_ledger_seq: 0,
        ext: xdr::LedgerEntryExt::V0,
    };
    env.host()
        .add_ledger_entry(&Rc::new(key), &Rc::new(entry), None)
        .unwrap();
    account_address(env, seed)
}

fn account_id(seed: u8) -> xdr::AccountId {
    xdr::AccountId(xdr::PublicKey::PublicKeyTypeEd25519(xdr::Uint256(
        [seed; 32],
    )))
}
