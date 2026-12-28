//! Tips for GitHub contributors, paid from the tipper's own wallet or held until the receiver
//! links one. PRD section 5 is the specification.
//!
//! There is no upgrade function: the code that an owner approves can't change.
#![no_std]

mod types;

use soroban_sdk::token::TokenClient;
use soroban_sdk::xdr::ToXdr;
use soroban_sdk::{
    contract, contractimpl, Address, Bytes, BytesN, Env, IntoVal, TryFromVal, Val, Vec,
};
pub use types::*;

const DAY: u64 = 86_400;
/// At the network's target of one ledger every 5 seconds.
const LEDGERS_PER_DAY: u32 = 17_280;

/// After this, a held tip may be refunded.
#[cfg(not(feature = "short-expiry"))]
const TIP_LIFETIME: u64 = 30 * DAY;
#[cfg(feature = "short-expiry")]
const TIP_LIFETIME: u64 = 60;
#[cfg(feature = "short-expiry")]
soroban_sdk::contractmeta!(key = "test_build", val = "tips expire after 60 seconds");

const RELINK_DELAY: u64 = 2 * DAY;
const MAX_LEGS: u32 = 10;
const MAX_CLAIMS: u32 = 20;

/// An entry with less than a month to live is extended to four, which outlasts a held tip.
const EXTEND_BELOW: u32 = 30 * LEDGERS_PER_DAY;
const EXTEND_TO: u32 = 120 * LEDGERS_PER_DAY;

#[contract]
pub struct TipJar;

#[contractimpl]
impl TipJar {
    pub fn __constructor(env: Env, admin: Address, operator: Address) {
        set_config(
            &env,
            Config {
                admin,
                operator,
                paused: false,
            },
        );
    }

    /// Approves the budget and opens a Tab that only `github_id` may spend from.
    #[allow(clippy::too_many_arguments)]
    pub fn open_tab(
        env: Env,
        owner: Address,
        github_id: u64,
        token: Address,
        budget: i128,
        per_tip_cap: Option<i128>,
        daily_cap: Option<i128>,
        live_until_ledger: u32,
    ) -> Result<(), Error> {
        owner.require_auth();
        if config(&env).paused {
            return Err(Error::Paused);
        }
        enabled_token(&env, &token)?;
        let old: Option<Tab> = load(&env, &Key::Tab(owner.clone(), token.clone()));
        if old.is_some_and(|tab| !expired(&env, &tab)) {
            return Err(Error::TabExists);
        }
        let tab = Tab {
            github_id,
            remaining: budget,
            per_tip_cap,
            daily_cap,
            day: today(&env),
            day_spent: 0,
            live_until_ledger,
        };
        sign_tab(&env, owner, token, tab)
    }

    /// Replaces every limit. `budget` is what may be spent from now on; what was already spent
    /// today still counts towards the daily cap.
    pub fn set_limits(
        env: Env,
        owner: Address,
        token: Address,
        budget: i128,
        per_tip_cap: Option<i128>,
        daily_cap: Option<i128>,
        live_until_ledger: u32,
    ) -> Result<(), Error> {
        owner.require_auth();
        extend_contract(&env);
        let old = live_tab(&env, &owner, &token)?;
        let tab = Tab {
            remaining: budget,
            per_tip_cap,
            daily_cap,
            live_until_ledger,
            ..old
        };
        sign_tab(&env, owner, token, tab)
    }

    pub fn close_tab(env: Env, owner: Address, token: Address) -> Result<(), Error> {
        owner.require_auth();
        extend_contract(&env);
        let key = Key::Tab(owner.clone(), token.clone());
        if !env.storage().persistent().has(&key) {
            return Err(Error::TabMissing);
        }
        env.storage().persistent().remove(&key);
        // The owner signs these arguments too, so they can't include the current ledger: the
        // transaction lands in a later one. A zero approval may name any ledger.
        TokenClient::new(&env, &token).approve(&owner, &env.current_contract_address(), &0, &0);
        TabClosed { owner, token }.publish(&env);
        Ok(())
    }

    /// A payment signed by the payer, without a Tab. Returns the tip's ID.
    pub fn tip(
        env: Env,
        payer: Address,
        nonce: BytesN<32>,
        receiver: u64,
        token: Address,
        amount: i128,
        refund_to: Option<Address>,
    ) -> Result<BytesN<32>, Error> {
        payer.require_auth();
        if config(&env).paused {
            return Err(Error::Paused);
        }
        let mut listed = enabled_token(&env, &token)?;
        let mut preimage = Bytes::from_slice(&env, b"wallet");
        preimage.append(&payer.clone().to_xdr(&env));
        preimage.append(&nonce.into());
        let tip_id = env.crypto().sha256(&preimage).to_bytes();
        let leg = Leg {
            tip_id: tip_id.clone(),
            receiver,
            amount,
        };
        let total = check_legs(&env, &listed, &Vec::from_array(&env, [leg.clone()]))?;

        let jar = env.current_contract_address();
        TokenClient::new(&env, &token).transfer(&payer, &jar, &total);
        settle(&env, &token, &mut listed, &payer, leg, refund_to)?;
        save(&env, &Key::Token(token), &listed);
        Ok(tip_id)
    }

    /// Pays everyone in `legs` from a Tab, or nobody.
    pub fn tip_from_tab(
        env: Env,
        owner: Address,
        github_id: u64,
        token: Address,
        legs: Vec<Leg>,
    ) -> Result<(), Error> {
        let config = config(&env);
        config.operator.require_auth();
        if config.paused {
            return Err(Error::Paused);
        }
        let mut listed = enabled_token(&env, &token)?;
        let mut tab: Tab =
            load(&env, &Key::Tab(owner.clone(), token.clone())).ok_or(Error::TabMissing)?;
        if tab.github_id != github_id {
            return Err(Error::WrongSender);
        }
        if expired(&env, &tab) {
            return Err(Error::TabExpired);
        }
        let total = check_legs(&env, &listed, &legs)?;
        if tab.per_tip_cap.is_some_and(|cap| total > cap) {
            return Err(Error::AbovePerTipCap);
        }
        let today = today(&env);
        if tab.day != today {
            tab.day = today;
            tab.day_spent = 0;
        }
        if tab.daily_cap.is_some_and(|cap| total > cap - tab.day_spent) {
            return Err(Error::AboveDailyCap);
        }
        if total > tab.remaining {
            return Err(Error::AboveBudget);
        }
        tab.day_spent += total;
        tab.remaining -= total;
        save(&env, &Key::Tab(owner.clone(), token.clone()), &tab);

        let jar = env.current_contract_address();
        TokenClient::new(&env, &token).transfer_from(&jar, &owner, &jar, &total);
        for leg in legs {
            settle(&env, &token, &mut listed, &owner, leg, Some(owner.clone()))?;
        }
        save(&env, &Key::Token(token), &listed);
        Ok(())
    }

    /// The first link only. The operator vouches for the GitHub account, the wallet for itself.
    pub fn link_wallet(env: Env, github_id: u64, wallet: Address) -> Result<(), Error> {
        config(&env).operator.require_auth();
        wallet.require_auth();
        if env.storage().persistent().has(&Key::Wallet(github_id)) {
            return Err(Error::WalletExists);
        }
        set_wallet(&env, github_id, wallet);
        Ok(())
    }

    /// Takes effect at once, and drops any pending relink.
    pub fn change_wallet(env: Env, github_id: u64, new_wallet: Address) -> Result<(), Error> {
        extend_contract(&env);
        linked_wallet(&env, github_id)?.require_auth();
        new_wallet.require_auth();
        set_wallet(&env, github_id, new_wallet);
        Ok(())
    }

    /// For someone who lost their wallet. The delay gives the current wallet time to cancel, and
    /// until it ends nothing is paid to this GitHub ID.
    pub fn request_relink(env: Env, github_id: u64, new_wallet: Address) -> Result<(), Error> {
        config(&env).operator.require_auth();
        new_wallet.require_auth();
        linked_wallet(&env, github_id)?;
        let key = Key::Relink(github_id);
        if env.storage().persistent().has(&key) {
            return Err(Error::RelinkPending);
        }
        let relink = Relink {
            new_wallet: new_wallet.clone(),
            ready_at: env.ledger().timestamp() + RELINK_DELAY,
        };
        save(&env, &key, &relink);
        RelinkRequested {
            github_id,
            new_wallet,
            ready_at: relink.ready_at,
        }
        .publish(&env);
        Ok(())
    }

    pub fn cancel_relink(env: Env, github_id: u64) -> Result<(), Error> {
        extend_contract(&env);
        linked_wallet(&env, github_id)?.require_auth();
        let key = Key::Relink(github_id);
        if !env.storage().persistent().has(&key) {
            return Err(Error::RelinkNotReady);
        }
        env.storage().persistent().remove(&key);
        RelinkCancelled { github_id }.publish(&env);
        Ok(())
    }

    pub fn finish_relink(env: Env, github_id: u64) -> Result<(), Error> {
        extend_contract(&env);
        let relink: Relink = load(&env, &Key::Relink(github_id)).ok_or(Error::RelinkNotReady)?;
        if env.ledger().timestamp() < relink.ready_at {
            return Err(Error::RelinkNotReady);
        }
        set_wallet(&env, github_id, relink.new_wallet);
        Ok(())
    }

    /// Pays held tips to their receivers' linked wallets, all or none. Anyone may call it.
    pub fn claim(env: Env, tip_ids: Vec<BytesN<32>>) -> Result<(), Error> {
        extend_contract(&env);
        if tip_ids.len() > MAX_CLAIMS {
            return Err(Error::TooManyLegs);
        }
        for id in tip_ids {
            let tip = held_tip(&env, &id)?;
            let receiver = tip.receiver;
            let wallet = linked_wallet(&env, receiver)?;
            if env.storage().persistent().has(&Key::Relink(receiver)) {
                return Err(Error::RelinkPending);
            }
            let (token, amount) = release(&env, &id, tip, Status::Paid, &wallet);
            TipClaimed {
                id,
                receiver,
                wallet,
                token,
                amount,
            }
            .publish(&env);
        }
        Ok(())
    }

    /// Returns an expired tip to the address recorded when it was sent. Anyone may call it.
    pub fn refund(env: Env, tip_id: BytesN<32>) -> Result<(), Error> {
        extend_contract(&env);
        let tip = held_tip(&env, &tip_id)?;
        let refund_to = tip.refund_to.clone().ok_or(Error::NoRefundAddress)?;
        if env.ledger().timestamp() < tip.expires_at {
            return Err(Error::NotExpired);
        }
        let (token, amount) = release(&env, &tip_id, tip, Status::Refunded, &refund_to);
        TipRefunded {
            id: tip_id,
            refund_to,
            token,
            amount,
        }
        .publish(&env);
        Ok(())
    }

    /// Lists a token or changes its limits. Tips already held are not affected.
    pub fn set_token(
        env: Env,
        token: Address,
        enabled: bool,
        min_tip: i128,
        max_tip: i128,
        escrow_cap: i128,
    ) -> Result<(), Error> {
        config(&env).admin.require_auth();
        if min_tip < 1 || max_tip < min_tip || escrow_cap < 0 {
            return Err(Error::AmountInvalid);
        }
        let key = Key::Token(token.clone());
        let old: Option<Token> = load(&env, &key);
        let listed = Token {
            enabled,
            min_tip,
            max_tip,
            escrow_cap,
            escrowed: old.map_or(0, |old| old.escrowed),
        };
        save(&env, &key, &listed);
        TokenSet {
            token,
            enabled,
            min_tip,
            max_tip,
            escrow_cap,
        }
        .publish(&env);
        Ok(())
    }

    /// Stops new tips and new Tabs. Claims, refunds and closing a Tab keep working.
    pub fn set_paused(env: Env, paused: bool) {
        let config = config(&env);
        config.admin.require_auth();
        set_config(&env, Config { paused, ..config });
    }

    pub fn set_operator(env: Env, operator: Address) {
        let config = config(&env);
        config.admin.require_auth();
        set_config(&env, Config { operator, ..config });
    }

    pub fn set_admin(env: Env, admin: Address) {
        let config = config(&env);
        config.admin.require_auth();
        set_config(&env, Config { admin, ..config });
    }

    pub fn get_tab(env: Env, owner: Address, token: Address) -> Option<Tab> {
        load(&env, &Key::Tab(owner, token))
    }

    pub fn get_tip(env: Env, tip_id: BytesN<32>) -> Option<Tip> {
        load(&env, &Key::Tip(tip_id))
    }

    pub fn get_wallet(env: Env, github_id: u64) -> Option<Address> {
        load(&env, &Key::Wallet(github_id))
    }

    /// The wallet change that is waiting out its delay, if there is one.
    pub fn get_relink(env: Env, github_id: u64) -> Option<Relink> {
        load(&env, &Key::Relink(github_id))
    }

    pub fn get_token(env: Env, token: Address) -> Option<Token> {
        load(&env, &Key::Token(token))
    }

    pub fn get_config(env: Env) -> Config {
        env.storage().instance().get(&Key::Config).unwrap()
    }
}

/// Checks the limits an owner signed, approves the budget and stores the Tab.
fn sign_tab(env: &Env, owner: Address, token: Address, tab: Tab) -> Result<(), Error> {
    let below_one = |cap: Option<i128>| cap.is_some_and(|cap| cap < 1);
    if tab.remaining < 1 || below_one(tab.per_tip_cap) || below_one(tab.daily_cap) {
        return Err(Error::AmountInvalid);
    }
    if expired(env, &tab) {
        return Err(Error::TabExpired);
    }
    // The token refuses an approval that outlives the network's longest entry lifetime.
    TokenClient::new(env, &token).approve(
        &owner,
        &env.current_contract_address(),
        &tab.remaining,
        &tab.live_until_ledger,
    );
    save(env, &Key::Tab(owner.clone(), token.clone()), &tab);
    TabSet {
        owner,
        token,
        github_id: tab.github_id,
        budget: tab.remaining,
        per_tip_cap: tab.per_tip_cap,
        daily_cap: tab.daily_cap,
        live_until_ledger: tab.live_until_ledger,
    }
    .publish(env);
    Ok(())
}

/// Returns the total, which is what every cap applies to.
fn check_legs(env: &Env, token: &Token, legs: &Vec<Leg>) -> Result<i128, Error> {
    if legs.is_empty() || legs.len() > MAX_LEGS {
        return Err(Error::TooManyLegs);
    }
    if legs.iter().any(|leg| leg.amount < token.min_tip) {
        return Err(Error::AmountInvalid);
    }
    let mut total: i128 = 0;
    for (n, leg) in (0..).zip(legs.iter()) {
        let repeated = legs.iter().take(n).any(|other| other.tip_id == leg.tip_id);
        if repeated || env.storage().persistent().has(&Key::Tip(leg.tip_id)) {
            return Err(Error::DuplicateTip);
        }
        total = total.checked_add(leg.amount).ok_or(Error::AboveMaxTip)?;
    }
    if total > token.max_tip {
        return Err(Error::AboveMaxTip);
    }
    Ok(total)
}

/// Passes on money the contract already holds, or keeps it for the receiver. Updates `listed`,
/// which the caller saves.
fn settle(
    env: &Env,
    token: &Address,
    listed: &mut Token,
    payer: &Address,
    leg: Leg,
    refund_to: Option<Address>,
) -> Result<(), Error> {
    let Leg {
        tip_id,
        receiver,
        amount,
    } = leg;
    let status = if pay_out(env, token, receiver, amount) {
        Status::Paid
    } else {
        listed.escrowed += amount;
        if listed.escrowed > listed.escrow_cap {
            return Err(Error::EscrowFull);
        }
        Status::Held
    };
    let created_at = env.ledger().timestamp();
    let tip = Tip {
        receiver,
        token: token.clone(),
        amount,
        refund_to: refund_to.clone(),
        created_at,
        expires_at: created_at + TIP_LIFETIME,
        status,
    };
    save(env, &Key::Tip(tip_id.clone()), &tip);
    TipSent {
        id: tip_id,
        payer: payer.clone(),
        receiver,
        token: token.clone(),
        amount,
        refund_to,
        created_at,
        expires_at: tip.expires_at,
        status,
    }
    .publish(env);
    Ok(())
}

/// False when there is no wallet, a relink is pending, or the wallet can't take this token.
fn pay_out(env: &Env, token: &Address, receiver: u64, amount: i128) -> bool {
    let Ok(wallet) = linked_wallet(env, receiver) else {
        return false;
    };
    if env.storage().persistent().has(&Key::Relink(receiver)) {
        return false;
    }
    matches!(
        TokenClient::new(env, token).try_transfer(
            &env.current_contract_address(),
            &wallet,
            &amount
        ),
        Ok(Ok(()))
    )
}

/// Moves a held tip out of escrow. If the transfer fails, so does the whole call.
fn release(env: &Env, id: &BytesN<32>, tip: Tip, status: Status, to: &Address) -> (Address, i128) {
    let (token, amount) = (tip.token.clone(), tip.amount);
    save(env, &Key::Tip(id.clone()), &Tip { status, ..tip });
    let key = Key::Token(token.clone());
    let mut listed: Token = load(env, &key).unwrap();
    listed.escrowed -= amount;
    save(env, &key, &listed);
    TokenClient::new(env, &token).transfer(&env.current_contract_address(), to, &amount);
    (token, amount)
}

fn held_tip(env: &Env, id: &BytesN<32>) -> Result<Tip, Error> {
    load(env, &Key::Tip(id.clone()))
        .filter(|tip: &Tip| tip.status == Status::Held)
        .ok_or(Error::NotHeld)
}

fn enabled_token(env: &Env, token: &Address) -> Result<Token, Error> {
    load(env, &Key::Token(token.clone()))
        .filter(|token: &Token| token.enabled)
        .ok_or(Error::TokenNotAllowed)
}

fn live_tab(env: &Env, owner: &Address, token: &Address) -> Result<Tab, Error> {
    let tab = load(env, &Key::Tab(owner.clone(), token.clone())).ok_or(Error::TabMissing)?;
    if expired(env, &tab) {
        return Err(Error::TabExpired);
    }
    Ok(tab)
}

fn expired(env: &Env, tab: &Tab) -> bool {
    tab.live_until_ledger < env.ledger().sequence()
}

fn today(env: &Env) -> u64 {
    env.ledger().timestamp() / DAY
}

fn linked_wallet(env: &Env, github_id: u64) -> Result<Address, Error> {
    load(env, &Key::Wallet(github_id)).ok_or(Error::WalletMissing)
}

fn set_wallet(env: &Env, github_id: u64, wallet: Address) {
    save(env, &Key::Wallet(github_id), &wallet);
    env.storage().persistent().remove(&Key::Relink(github_id));
    WalletLinked { github_id, wallet }.publish(env);
}

/// For functions that change something: reading the roles also keeps the contract alive.
fn config(env: &Env) -> Config {
    extend_contract(env);
    env.storage().instance().get(&Key::Config).unwrap()
}

fn set_config(env: &Env, config: Config) {
    env.storage().instance().set(&Key::Config, &config);
    ConfigChanged {
        admin: config.admin,
        operator: config.operator,
        paused: config.paused,
    }
    .publish(env);
}

fn extend_contract(env: &Env) {
    env.storage().instance().extend_ttl(EXTEND_BELOW, EXTEND_TO);
}

fn load<T: TryFromVal<Env, Val>>(env: &Env, key: &Key) -> Option<T> {
    let value = env.storage().persistent().get(key);
    if value.is_some() {
        extend(env, key);
    }
    value
}

fn save<T: IntoVal<Env, Val>>(env: &Env, key: &Key, value: &T) {
    env.storage().persistent().set(key, value);
    extend(env, key);
}

fn extend(env: &Env, key: &Key) {
    let storage = env.storage().persistent();
    storage.extend_ttl(key, EXTEND_BELOW, EXTEND_TO);
}

#[cfg(test)]
mod test;
