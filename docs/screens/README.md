# Screens

Taken by the browser tests in `apps/web/e2e` at 360 and 1280 px, and the home page at 768 px as well. The same run scans every one for accessibility problems at all three widths.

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

## The home page, phase 6

| State   | Pictures                                      |
| ------- | --------------------------------------------- |
| Full    | `clay-home-*`, `grass-home-*`                 |
| Empty   | `grass-home-empty-*`                          |
| Loading | `clay-home-loading-*`                         |
| Error   | `clay-home-no-tips-read-*`                    |
| Live    | `tip-landing.gif`, a real testnet tip landing |

`clay-person`, `clay-repository`, `clay-board-received` and `clay-board-no-match` are new too.

## The final review, phase 9

| Screen          | What was wrong                                                                      | What changed                                                                                   |
| --------------- | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Practice thread | The comment box, the first thing a judge needs, was below every earlier comment     | It comes first, with the reply and receipt beside it. On phones the earlier comments come last |
| Tip someone     | Choosing one person or one way to pay looked like ticking boxes                     | Round radio buttons                                                                            |
| Extension page  | "Works with the live site" was in the red kept for errors, though nothing was wrong | Plain bold text                                                                                |

Still weak: with few tips, the slips' half ends before the thread does on wide screens.
