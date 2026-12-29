/** What people read when something can't be done. The contract decides; these only explain. */
const WORDS: Record<string, string> = {
  AboveBudget: "The sender's Tab didn't have that much left.",
  AboveDailyCap: "It would have passed the sender's daily limit.",
  AbovePerTipCap: "It was over the sender's limit per tip.",
  AccountMissing: 'That wallet has no account on this network yet. Add a little XLM to it first.',
  AboveMaxTip: "That's more than Commend allows in one tip.",
  AlreadySent: 'That was sent already. Reload the page to see it.',
  AlreadySponsored: "We've already set up a wallet for you once. This one needs its own XLM.",
  AmountInvalid: 'That amount is too small. The minimum is 0.1 XLM, or 0.01 of any other currency.',
  BadSignature:
    "The signature isn't from the wallet you chose. Check which account is active in it.",
  CommentRefused:
    "GitHub didn't let you comment there, so nothing was posted. The thread may be locked.",
  EscrowFull: 'Too much of that currency is waiting to be claimed already. Nothing was sent.',
  LowBalance: "Your wallet doesn't hold enough for this tip.",
  Misread:
    'Commend would read that differently, so nothing was posted. Check the amount and the note, which has to be one line of up to 120 characters.',
  NetworkChanged:
    'This repository has switched to another network, so nothing was posted. Close this and open it again.',
  NotAPerson: "That isn't a person's account, so it can't be tipped.",
  NotInstalled: "Commend isn't on this repository yet.",
  NotOnLedger: 'It never reached the ledger, so no money moved.',
  NoSuchAccount: "We couldn't find that person on GitHub.",
  NoSuchThread:
    "We can't see that thread. It may be private, or the link may be wrong, or Commend isn't on that repository yet.",
  NotAContributor: "That person can't be tipped on this thread.",
  NothingToSetUp: 'This wallet is ready already.',
  NothingWaiting: 'We set up a new wallet once a tip is waiting for you.',
  NotPrepared: "We didn't prepare that transaction, so we won't send it.",
  NotPaid: 'No payment arrived within 60 minutes. If you sent one with this memo, it still counts.',
  OwnTip: "You can't tip yourself.",
  Paused: 'New tips and Tabs are paused. Claiming, refunds and revoking still work.',
  QrOff: "This server can't take that currency by QR code. Pay from a connected wallet instead.",
  RateLimited: "That's 20 tips in an hour, which is the limit. Nothing was posted.",
  RefundUnusable:
    "That refund address can't receive this currency. Check it, or leave the field empty.",
  RelinkNotReady: 'The switch can be finished 48 hours after it was requested.',
  RelinkPending: 'A switch to another wallet is already waiting.',
  SignInAgain: 'Sign in to Commend again to keep tipping.',
  SponsorLimit: "We've set up as many new wallets as we can today. Please try again tomorrow.",
  TabExists: 'You already have a Tab for this currency. Change its limits instead.',
  TabExpired: 'That Tab has expired. Open a new one.',
  TabMissing: 'There is no open Tab for this currency in that wallet.',
  TokenNotAllowed: "Commend doesn't support that currency here.",
  TooLate: 'That took more than five minutes, so it expired. Nothing changed. Please try again.',
  TooManyChanges: "That's a lot of wallet changes for one day. Please try again tomorrow.",
  TooManyRequests:
    'That was 10 tips from your connection in an hour, which is the limit without signing in. Sign in, or try again later.',
  Unconfirmed:
    "GitHub didn't confirm the comment, so it may or may not be there. Look at the thread before you send another.",
  WaitedTooLong: 'It was never signed, or no Tab was opened in time. No money moved.',
  WalletExists: 'Your GitHub account already has a linked wallet.',
  WalletMissing: 'Your GitHub account has no linked wallet yet.',
};

export const explain = (code: string): string =>
  WORDS[code] ?? "Stellar's contract refused this. Nothing changed.";

/** Stellar's own reasons for not taking a transaction. */
export const explainRejection = (reason: string): string =>
  ({
    txInsufficientBalance: "Your wallet doesn't hold enough XLM for the network fee.",
    txNoAccount: 'That wallet has no account on this network yet.',
    txBadSeq: 'Your wallet sent something else in the meantime.',
    txBadAuth: "That wallet needs more than one signature, which Commend can't collect.",
  })[reason] ?? "Stellar didn't take the transaction.";
