# Screens

Taken by the browser tests in `apps/web/e2e` at 360 and 1280 px. The same run scans each one for accessibility problems, and at 768 px too.

- **`clay-*`** is the demo on testnet. Its people are made up; its payments are real testnet ones.
- **`grass-*` is not mainnet.** Nothing is deployed there yet. It is a look-only test server whose "mainnet" points at the demo's testnet contract, with the demo's tips copied over. That is why TUSD, a testnet coin, appears on grass. The two `grass-qr-*` tips were written straight into its database; no money moved.
- **`*-no-answer`** comes from the same server, whose testnet address is unreachable on purpose.

## The three weakest screens, and what changed

Compare `before/` with the current pictures.

| Screen                                                                     | What was wrong                                                                                                           | What changed                                                                                                       |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| Sending limits without a Tab (`before/sending-empty`, now `grass-sending`) | Four tall, identical, empty panels. The page's one task was lost among them                                              | A currency without a Tab takes one line, so the explanation and the first step stand out. Open Tabs keep the board |
| Practice thread (`before/practice`, now `clay-practice`)                   | The bot's reply was stretched down the page with large gaps, and the receipt, the point of the demo, was only a link     | The reply sits together, and the newest receipt is a slip above it that slides in when a tip lands                 |
| Home (`before/home`, now `clay-home`)                                      | The example was a third of a split, `3.3333334 XLM`, in small type, and "Sign in with GitHub" took a third row on phones | It shows a tip with a note, larger, exactly as the bot words it. Phones get a two-row strip                        |

Still weak: the home page's left half ends early on wide screens. The leaderboard takes that place in phase 6.
