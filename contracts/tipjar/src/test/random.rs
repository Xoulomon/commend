//! Long random sequences of calls, checked after every step against PRD section 5's invariants, a
//! model of each Tab kept from the owner's signatures alone, and an index built only from events.
//!
//! A failure prints its seed. Replay it with `TIPJAR_SEED=<seed> cargo test random`.

use super::*;
use crate::{RELINK_DELAY, TIP_LIFETIME};
use soroban_sdk::testutils::{EnvTestConfig, Events as _};
use soroban_sdk::{TryIntoVal, Val};
use std::collections::BTreeMap;
use std::panic::{catch_unwind, resume_unwind, AssertUnwindSafe};
use std::time::{SystemTime, UNIX_EPOCH};

const RUNS: u64 = 48;
const STEPS: usize = 150;
const THREADS: u64 = 4;

const TOKENS: usize = 2;
const OWNERS: usize = 3;
const RECEIVERS: u64 = 4;

#[test]
fn random_sequences_keep_every_invariant() {
    if let Ok(seed) = std::env::var("TIPJAR_SEED") {
        World::new(seed.parse().unwrap()).run();
        return;
    }
    let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap();
    let first = now.as_micros() as u64;
    let done = std::thread::scope(|scope| {
        let threads: std::vec::Vec<_> = (0..THREADS)
            .map(|thread| {
                scope.spawn(move || {
                    let mut done = BTreeMap::new();
                    for run in (thread..RUNS).step_by(THREADS as usize) {
                        let seed = first + run;
                        match catch_unwind(AssertUnwindSafe(|| World::new(seed).run())) {
                            Ok(counts) => {
                                for (name, count) in counts {
                                    *done.entry(name).or_insert(0) += count;
                                }
                            }
                            Err(cause) => {
                                std::eprintln!("FAILED with TIPJAR_SEED={seed}");
                                resume_unwind(cause);
                            }
                        }
                    }
                    done
                })
            })
            .collect();
        let mut done = BTreeMap::new();
        for thread in threads {
            for (name, count) in thread
                .join()
                .expect("a random run failed; its seed is above")
            {
                *done.entry(name).or_insert(0) += count;
            }
        }
        done
    });
    std::println!("successful calls: {done:?}");
    for name in OPERATIONS {
        assert!(done.contains_key(name), "{name} never succeeded");
    }
}

const OPERATIONS: [&str; 14] = [
    "open_tab",
    "set_limits",
    "close_tab",
    "tip",
    "tip_from_tab",
    "link_wallet",
    "change_wallet",
    "request_relink",
    "cancel_relink",
    "finish_relink",
    "claim",
    "refund",
    "set_token",
    "set_paused",
];

/// SplitMix64: enough for tests, and the same on every machine.
struct Random(u64);

impl Random {
    fn below(&mut self, limit: u64) -> u64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        (z ^ (z >> 31)) % limit
    }

    fn index(&mut self, len: usize) -> usize {
        self.below(len as u64) as usize
    }

    fn chance(&mut self, percent: u64) -> bool {
        self.below(100) < percent
    }

    fn amount(&mut self, limit: i128) -> i128 {
        1 + i128::from(self.below(limit as u64))
    }

    fn cap(&mut self, limit: i128) -> Option<i128> {
        self.chance(60).then(|| self.amount(limit))
    }
}

/// What an owner last signed, and what has been spent since.
struct SignedTab {
    github_id: u64,
    left: i128,
    per_tip: Option<i128>,
    daily: Option<i128>,
    until: u32,
    spent: BTreeMap<u64, i128>,
}

struct World {
    env: Env,
    random: Random,
    jar: TipJarClient<'static>,
    tokens: std::vec::Vec<Address>,
    /// Owners first, then wallets, then the contract.
    people: std::vec::Vec<Address>,
    tabs: BTreeMap<(usize, usize), SignedTab>,
    /// Built from events only.
    tips: BTreeMap<[u8; 32], Tip>,
    linked: BTreeMap<u64, Address>,
    relinks: BTreeMap<u64, Relink>,
    next_id: u64,
    done: BTreeMap<&'static str, u32>,
}

impl World {
    fn new(seed: u64) -> World {
        let env = Env::new_with_config(EnvTestConfig {
            capture_snapshot_at_drop: false,
        });
        env.mock_all_auths();
        env.ledger().with_mut(|ledger| {
            ledger.timestamp = START;
            ledger.sequence_number = START_LEDGER;
            ledger.base_reserve = 5_000_000;
            ledger.min_persistent_entry_ttl = 120 * LEDGERS_PER_DAY;
            ledger.min_temp_entry_ttl = LEDGERS_PER_DAY;
            ledger.max_entry_ttl = 180 * LEDGERS_PER_DAY;
        });
        let admin = Address::generate(&env);
        let operator = Address::generate(&env);
        let jar = TipJarClient::new(&env, &env.register(TipJar, (&admin, &operator)));
        let tokens = std::vec![asset(&env), asset(&env)];
        let mut people: std::vec::Vec<Address> =
            (0..OWNERS).map(|_| Address::generate(&env)).collect();
        for token in &tokens {
            jar.set_token(token, &true, &1, &300, &1_500);
            for owner in &people {
                StellarAssetClient::new(&env, token).mint(owner, &4_000);
            }
        }
        // Two wallets take anything. Two are classic accounts that start without trustlines.
        people.extend([Address::generate(&env), Address::generate(&env)]);
        people.extend([account(&env, 1, 10 * XLM), account(&env, 2, 10 * XLM)]);
        people.push(jar.address.clone());
        World {
            env,
            random: Random(seed),
            jar,
            tokens,
            people,
            tabs: BTreeMap::new(),
            tips: BTreeMap::new(),
            linked: BTreeMap::new(),
            relinks: BTreeMap::new(),
            next_id: 0,
            done: BTreeMap::new(),
        }
    }

    fn run(mut self) -> BTreeMap<&'static str, u32> {
        for _ in 0..STEPS {
            let before = self.balances();
            let moved = self.step();
            let after = self.balances();
            for (place, balance) in &after {
                let expected = before[place] + moved.get(place).unwrap_or(&0);
                assert_eq!(
                    *balance, expected,
                    "money moved without an event: {place:?}"
                );
            }
            self.check();
        }
        self.done
    }

    fn balances(&self) -> BTreeMap<(usize, usize), i128> {
        let mut balances = BTreeMap::new();
        for (t, token) in self.tokens.iter().enumerate() {
            let client = TokenClient::new(&self.env, token);
            for (p, person) in self.people.iter().enumerate() {
                // An account without a trustline has no balance to read.
                let balance = client.try_balance(person).map_or(0, |value| value.unwrap());
                balances.insert((t, p), balance);
            }
        }
        balances
    }

    fn check(&self) {
        for (t, token) in self.tokens.iter().enumerate() {
            let held: i128 = self
                .tips
                .values()
                .filter(|tip| tip.token == *token && tip.status == Status::Held)
                .map(|tip| tip.amount)
                .sum();
            let escrowed = self.jar.get_token(token).unwrap().escrowed;
            assert_eq!(escrowed, held, "escrow count");
            let balance = TokenClient::new(&self.env, token).balance(&self.jar.address);
            assert!(balance >= escrowed, "escrow is not covered");
            for o in 0..OWNERS {
                let tab = self.jar.get_tab(&self.people[o], token);
                let signed = self.tabs.get(&(o, t));
                assert_eq!(
                    tab.map(|tab| (tab.github_id, tab.remaining, tab.live_until_ledger)),
                    signed.map(|tab| (tab.github_id, tab.left, tab.until))
                );
            }
        }
        for (id, tip) in &self.tips {
            let id = BytesN::from_array(&self.env, id);
            assert_eq!(self.jar.get_tip(&id).as_ref(), Some(tip), "index differs");
        }
        for github_id in 1..=RECEIVERS {
            let (wallet, relink) = (self.linked.get(&github_id), self.relinks.get(&github_id));
            assert_eq!(self.jar.get_wallet(&github_id).as_ref(), wallet);
            assert_eq!(self.jar.get_relink(&github_id).as_ref(), relink);
        }
    }

    /// Makes one random call, and returns how the events say that money moved.
    fn step(&mut self) -> BTreeMap<(usize, usize), i128> {
        let t = self.random.index(TOKENS);
        let o = self.random.index(OWNERS);
        let token = self.tokens[t].clone();
        let owner = self.people[o].clone();
        let receiver = 1 + self.random.below(RECEIVERS);
        let wallet = self.people[OWNERS + self.random.index(4)].clone();
        let sequence = self.env.ledger().sequence();

        let (name, ok) = match self.random.below(100) {
            0..=9 => {
                let limits = self.limits();
                let github_id = 1_000 + o as u64;
                let result = self.jar.try_open_tab(
                    &owner, &github_id, &token, &limits.0, &limits.1, &limits.2, &limits.3,
                );
                if result.is_ok() {
                    if let Some(old) = self.tabs.get(&(o, t)) {
                        assert!(old.until < sequence, "replaced a live Tab");
                    }
                    self.sign(o, t, github_id, limits, BTreeMap::new());
                }
                ("open_tab", result.is_ok())
            }
            10..=16 => {
                let limits = self.limits();
                let result = self
                    .jar
                    .try_set_limits(&owner, &token, &limits.0, &limits.1, &limits.2, &limits.3);
                if result.is_ok() {
                    let old = self.tabs.remove(&(o, t)).unwrap();
                    self.sign(o, t, old.github_id, limits, old.spent);
                }
                ("set_limits", result.is_ok())
            }
            17..=18 => {
                let ok = self.jar.try_close_tab(&owner, &token).is_ok();
                assert_eq!(ok, self.tabs.remove(&(o, t)).is_some());
                ("close_tab", ok)
            }
            19..=26 => {
                let nonce = self.fresh_id();
                let refund_to = self.random.chance(60).then(|| owner.clone());
                let amount = self.random.amount(200);
                let result = self
                    .jar
                    .try_tip(&owner, &nonce, &receiver, &token, &amount, &refund_to);
                ("tip", result.is_ok())
            }
            27..=54 => ("tip_from_tab", self.tip_from_tab(o, t)),
            55..=60 => {
                let result = self.jar.try_link_wallet(&receiver, &wallet);
                ("link_wallet", result.is_ok())
            }
            61..=62 => {
                let result = self.jar.try_change_wallet(&receiver, &wallet);
                ("change_wallet", result.is_ok())
            }
            63..=65 => {
                let result = self.jar.try_request_relink(&receiver, &wallet);
                ("request_relink", result.is_ok())
            }
            66 => {
                let result = self.jar.try_cancel_relink(&receiver);
                ("cancel_relink", result.is_ok())
            }
            67..=69 => {
                let result = self.jar.try_finish_relink(&receiver);
                if result.is_ok() {
                    let now = self.env.ledger().timestamp();
                    assert!(self.relinks[&receiver].ready_at <= now);
                }
                ("finish_relink", result.is_ok())
            }
            70..=76 => {
                let mut ids = vec![&self.env];
                for _ in 0..=self.random.below(2) {
                    ids.push_back(self.held_id());
                }
                ("claim", self.jar.try_claim(&ids).is_ok())
            }
            77..=84 => {
                let id = self.held_id();
                let ok = self.jar.try_refund(&id).is_ok();
                if ok {
                    let now = self.env.ledger().timestamp();
                    assert!(self.tips[&id.to_array()].expires_at <= now);
                }
                ("refund", ok)
            }
            85..=86 => {
                let (max, cap) = (self.random.amount(400), self.random.amount(3_000));
                let enabled = self.random.chance(85);
                let result = self.jar.try_set_token(&token, &enabled, &1, &max, &cap);
                ("set_token", result.is_ok())
            }
            87..=88 => {
                let paused = self.random.chance(40);
                ("set_paused", self.jar.try_set_paused(&paused).is_ok())
            }
            89..=90 => {
                StellarAssetClient::new(&self.env, &token).trust(&wallet);
                return BTreeMap::new();
            }
            _ => {
                let seconds = match self.random.below(10) {
                    0..=6 => self.random.below(DAY),
                    7..=8 => RELINK_DELAY,
                    _ => TIP_LIFETIME,
                };
                self.env.ledger().with_mut(|ledger| {
                    ledger.timestamp += seconds;
                    ledger.sequence_number += (seconds / 5) as u32;
                });
                return BTreeMap::new();
            }
        };
        if !ok {
            return BTreeMap::new();
        }
        *self.done.entry(name).or_insert(0) += 1;
        self.index_events()
    }

    fn limits(&mut self) -> (i128, Option<i128>, Option<i128>, u32) {
        let days = self.random.below(60) as u32;
        (
            self.random.amount(1_000),
            self.random.cap(300),
            self.random.cap(400),
            self.env.ledger().sequence() + days * LEDGERS_PER_DAY,
        )
    }

    fn sign(
        &mut self,
        o: usize,
        t: usize,
        github_id: u64,
        limits: (i128, Option<i128>, Option<i128>, u32),
        spent: BTreeMap<u64, i128>,
    ) {
        let (left, per_tip, daily, until) = limits;
        self.tabs.insert(
            (o, t),
            SignedTab {
                github_id,
                left,
                per_tip,
                daily,
                until,
                spent,
            },
        );
    }

    /// Predicts from the model alone whether the contract must accept the tip.
    fn tip_from_tab(&mut self, o: usize, t: usize) -> bool {
        let (owner, token) = (self.people[o].clone(), self.tokens[t].clone());
        let github_id = 1_000 + self.random.index(OWNERS * 4).min(o) as u64;
        let mut legs = vec![&self.env];
        let (mut total, mut held, mut fresh) = (0, 0, true);
        let mut seen = std::vec::Vec::new();
        // Half of the tips are one leg that reaches the tightest limit, or passes it by one.
        let edge = self.random.chance(50).then(|| self.edge(o, t));
        let more = if edge.is_some() {
            0
        } else {
            self.random.below(3)
        };
        for _ in 0..=more {
            let tip_id = if self.random.chance(4) {
                self.known_id()
            } else {
                self.fresh_id()
            };
            let id = tip_id.to_array();
            fresh &= !seen.contains(&id) && !self.tips.contains_key(&id);
            seen.push(id);
            let receiver = 1 + self.random.below(RECEIVERS);
            let amount = edge.unwrap_or_else(|| self.random.amount(120));
            total += amount;
            if self.payable(receiver, &token).is_none() {
                held += amount;
            }
            legs.push_back(Leg {
                tip_id,
                receiver,
                amount,
            });
        }
        let config = self.jar.get_config();
        let listed = self.jar.get_token(&token).unwrap();
        let funds = TokenClient::new(&self.env, &token).balance(&owner);
        let day = self.env.ledger().timestamp() / DAY;
        let sequence = self.env.ledger().sequence();
        let allowed = self.tabs.get(&(o, t)).is_some_and(|tab| {
            let today = tab.spent.get(&day).unwrap_or(&0) + total;
            tab.github_id == github_id
                && tab.until >= sequence
                && total <= tab.left
                && tab.per_tip.is_none_or(|cap| total <= cap)
                && tab.daily.is_none_or(|cap| today <= cap)
        }) && !config.paused
            && listed.enabled
            && fresh
            && total <= listed.max_tip
            && total <= funds
            && (held == 0 || listed.escrowed + held <= listed.escrow_cap);

        let result = self.jar.try_tip_from_tab(&owner, &github_id, &token, &legs);
        assert_eq!(result.is_ok(), allowed, "{result:?} for {legs:?}");
        if allowed {
            let tab = self.tabs.get_mut(&(o, t)).unwrap();
            tab.left -= total;
            *tab.spent.entry(day).or_insert(0) += total;
        }
        allowed
    }

    fn edge(&mut self, o: usize, t: usize) -> i128 {
        let day = self.env.ledger().timestamp() / DAY;
        let max_tip = self.jar.get_token(&self.tokens[t]).unwrap().max_tip;
        let limit = self.tabs.get(&(o, t)).map_or(max_tip, |tab| {
            let today = tab.spent.get(&day).unwrap_or(&0);
            max_tip
                .min(tab.left)
                .min(tab.per_tip.unwrap_or(max_tip))
                .min(tab.daily.map_or(max_tip, |cap| cap - today))
        });
        (limit + i128::from(self.random.below(2))).max(1)
    }

    /// The wallet that a new tip to `receiver` must reach at once, if there is one.
    fn payable(&self, receiver: u64, token: &Address) -> Option<Address> {
        let wallet = self.linked.get(&receiver)?;
        let takes_it = TokenClient::new(&self.env, token)
            .try_balance(wallet)
            .is_ok();
        (takes_it && !self.relinks.contains_key(&receiver)).then(|| wallet.clone())
    }

    fn fresh_id(&mut self) -> BytesN<32> {
        self.next_id += 1;
        let mut id = [0; 32];
        id[..8].copy_from_slice(&self.next_id.to_be_bytes());
        BytesN::from_array(&self.env, &id)
    }

    fn known_id(&mut self) -> BytesN<32> {
        if self.tips.is_empty() {
            return self.fresh_id();
        }
        let n = self.random.index(self.tips.len());
        BytesN::from_array(&self.env, self.tips.keys().nth(n).unwrap())
    }

    /// Usually a tip that is still held.
    fn held_id(&mut self) -> BytesN<32> {
        let held: std::vec::Vec<_> = self
            .tips
            .iter()
            .filter(|(_, tip)| tip.status == Status::Held)
            .map(|(id, _)| *id)
            .collect();
        if held.is_empty() || self.random.chance(20) {
            return self.known_id();
        }
        BytesN::from_array(&self.env, &held[self.random.index(held.len())])
    }

    fn index_events(&mut self) -> BTreeMap<(usize, usize), i128> {
        let events = self
            .env
            .events()
            .all()
            .filter_by_contract(&self.jar.address);
        let mut moved = BTreeMap::new();
        for event in events.events() {
            let xdr::ContractEventBody::V0(body) = &event.body;
            let event = Fields {
                env: &self.env,
                topics: &body.topics,
                data: &body.data,
            };
            match event.topic::<soroban_sdk::Symbol>(0) {
                name if name == symbol(&self.env, "tip_sent") => {
                    let id: BytesN<32> = event.topic(1);
                    let payer: Address = event.topic(2);
                    let tip = Tip {
                        receiver: event.topic(3),
                        token: event.field("token").unwrap(),
                        amount: event.field("amount").unwrap(),
                        refund_to: event.field("refund_to"),
                        created_at: event.field("created_at").unwrap(),
                        expires_at: event.field("expires_at").unwrap(),
                        status: event.field("status").unwrap(),
                    };
                    let goes_to = match self.payable(tip.receiver, &tip.token) {
                        Some(wallet) => {
                            assert_eq!(tip.status, Status::Paid);
                            wallet
                        }
                        None => {
                            assert_eq!(tip.status, Status::Held);
                            self.jar.address.clone()
                        }
                    };
                    self.moves(&mut moved, &tip.token, &payer, &goes_to, tip.amount);
                    assert!(self.tips.insert(id.to_array(), tip).is_none(), "ID reused");
                }
                name if name == symbol(&self.env, "tip_claimed") => {
                    let id: BytesN<32> = event.topic(1);
                    let mut tip = self.tips[&id.to_array()].clone();
                    assert_eq!(tip.status, Status::Held, "left Held twice");
                    assert!(
                        !self.relinks.contains_key(&tip.receiver),
                        "paid while frozen"
                    );
                    let wallet = self.linked[&tip.receiver].clone();
                    let jar = self.jar.address.clone();
                    self.moves(&mut moved, &tip.token, &jar, &wallet, tip.amount);
                    tip.status = Status::Paid;
                    self.tips.insert(id.to_array(), tip);
                }
                name if name == symbol(&self.env, "tip_refunded") => {
                    let id: BytesN<32> = event.topic(1);
                    let mut tip = self.tips[&id.to_array()].clone();
                    assert_eq!(tip.status, Status::Held, "left Held twice");
                    let refund_to = tip.refund_to.clone().unwrap();
                    let jar = self.jar.address.clone();
                    self.moves(&mut moved, &tip.token, &jar, &refund_to, tip.amount);
                    tip.status = Status::Refunded;
                    self.tips.insert(id.to_array(), tip);
                }
                name if name == symbol(&self.env, "wallet_linked") => {
                    let github_id = event.topic(1);
                    self.relinks.remove(&github_id);
                    self.linked
                        .insert(github_id, event.field("wallet").unwrap());
                }
                name if name == symbol(&self.env, "relink_requested") => {
                    let relink = Relink {
                        new_wallet: event.field("new_wallet").unwrap(),
                        ready_at: event.field("ready_at").unwrap(),
                    };
                    self.relinks.insert(event.topic(1), relink);
                }
                name if name == symbol(&self.env, "relink_cancelled") => {
                    self.relinks.remove(&event.topic(1));
                }
                _ => {}
            }
        }
        moved
    }

    fn moves(
        &self,
        moved: &mut BTreeMap<(usize, usize), i128>,
        token: &Address,
        from: &Address,
        to: &Address,
        amount: i128,
    ) {
        let t = self.tokens.iter().position(|one| one == token).unwrap();
        let place = |who| (t, self.people.iter().position(|one| one == who).unwrap());
        *moved.entry(place(from)).or_insert(0) -= amount;
        *moved.entry(place(to)).or_insert(0) += amount;
    }
}

struct Fields<'a> {
    env: &'a Env,
    topics: &'a [xdr::ScVal],
    data: &'a xdr::ScVal,
}

impl Fields<'_> {
    fn topic<T: TryFromVal<Env, Val>>(&self, n: usize) -> T {
        self.read(&self.topics[n])
    }

    /// `None` when the event leaves the field out.
    fn field<T: TryFromVal<Env, Val>>(&self, name: &str) -> Option<T> {
        let xdr::ScVal::Map(Some(map)) = self.data else {
            panic!("event data is not a map");
        };
        let named = |key: &xdr::ScVal| matches!(key, xdr::ScVal::Symbol(key) if key.0.as_slice() == name.as_bytes());
        let entry = map.iter().find(|entry| named(&entry.key))?;
        Some(self.read(&entry.val))
    }

    fn read<T: TryFromVal<Env, Val>>(&self, value: &xdr::ScVal) -> T {
        let value: Val = value.try_into_val(self.env).unwrap();
        value.try_into_val(self.env).ok().unwrap()
    }
}

fn symbol(env: &Env, name: &str) -> soroban_sdk::Symbol {
    soroban_sdk::Symbol::new(env, name)
}
