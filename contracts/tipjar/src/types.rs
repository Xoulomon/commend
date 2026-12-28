use soroban_sdk::{contracterror, contractevent, contracttype, Address, BytesN};

#[contracterror]
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Error {
    Paused = 1,
    TokenNotAllowed = 2,
    AmountInvalid = 3,
    AboveMaxTip = 4,
    TabMissing = 5,
    TabExists = 6,
    TabExpired = 7,
    WrongSender = 8,
    AbovePerTipCap = 9,
    AboveDailyCap = 10,
    AboveBudget = 11,
    DuplicateTip = 12,
    TooManyLegs = 13,
    EscrowFull = 14,
    WalletMissing = 15,
    WalletExists = 16,
    RelinkPending = 17,
    RelinkNotReady = 18,
    NotHeld = 19,
    NotExpired = 20,
    NoRefundAddress = 21,
}

#[contracttype]
pub enum Key {
    Config,
    Token(Address),
    /// Owner, then token.
    Tab(Address, Address),
    /// GitHub ID.
    Wallet(u64),
    /// GitHub ID.
    Relink(u64),
    Tip(BytesN<32>),
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Config {
    pub admin: Address,
    pub operator: Address,
    pub paused: bool,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Token {
    pub enabled: bool,
    pub min_tip: i128,
    pub max_tip: i128,
    pub escrow_cap: i128,
    /// The sum of this token's held tips.
    pub escrowed: i128,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Tab {
    /// The only GitHub account that may spend from this Tab, signed for by the owner.
    pub github_id: u64,
    pub remaining: i128,
    pub per_tip_cap: Option<i128>,
    pub daily_cap: Option<i128>,
    /// The UTC day, counted from 1970, that `day_spent` belongs to.
    pub day: u64,
    pub day_spent: i128,
    /// The last ledger in which the Tab works, as for a token approval.
    pub live_until_ledger: u32,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Relink {
    pub new_wallet: Address,
    pub ready_at: u64,
}

#[contracttype]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Status {
    Held = 0,
    Paid = 1,
    Refunded = 2,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Tip {
    /// GitHub ID.
    pub receiver: u64,
    pub token: Address,
    pub amount: i128,
    pub refund_to: Option<Address>,
    pub created_at: u64,
    pub expires_at: u64,
    pub status: Status,
}

/// One person's share of a payment from a Tab.
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Leg {
    pub tip_id: BytesN<32>,
    pub receiver: u64,
    pub amount: i128,
}

/// A Tab was opened or its limits replaced.
#[contractevent]
pub struct TabSet {
    #[topic]
    pub owner: Address,
    #[topic]
    pub token: Address,
    pub github_id: u64,
    pub budget: i128,
    pub per_tip_cap: Option<i128>,
    pub daily_cap: Option<i128>,
    pub live_until_ledger: u32,
}

#[contractevent]
pub struct TabClosed {
    #[topic]
    pub owner: Address,
    #[topic]
    pub token: Address,
}

#[contractevent]
pub struct TipSent {
    #[topic]
    pub id: BytesN<32>,
    #[topic]
    pub payer: Address,
    #[topic]
    pub receiver: u64,
    pub token: Address,
    pub amount: i128,
    pub refund_to: Option<Address>,
    pub created_at: u64,
    pub expires_at: u64,
    pub status: Status,
}

#[contractevent]
pub struct TipClaimed {
    #[topic]
    pub id: BytesN<32>,
    #[topic]
    pub receiver: u64,
    pub wallet: Address,
    pub token: Address,
    pub amount: i128,
}

#[contractevent]
pub struct TipRefunded {
    #[topic]
    pub id: BytesN<32>,
    pub refund_to: Address,
    pub token: Address,
    pub amount: i128,
}

/// The GitHub ID is now paid at `wallet`, and no relink is pending.
#[contractevent]
pub struct WalletLinked {
    #[topic]
    pub github_id: u64,
    pub wallet: Address,
}

#[contractevent]
pub struct RelinkRequested {
    #[topic]
    pub github_id: u64,
    pub new_wallet: Address,
    pub ready_at: u64,
}

#[contractevent]
pub struct RelinkCancelled {
    #[topic]
    pub github_id: u64,
}

#[contractevent]
pub struct ConfigChanged {
    pub admin: Address,
    pub operator: Address,
    pub paused: bool,
}

#[contractevent]
pub struct TokenSet {
    #[topic]
    pub token: Address,
    pub enabled: bool,
    pub min_tip: i128,
    pub max_tip: i128,
    pub escrow_cap: i128,
}
