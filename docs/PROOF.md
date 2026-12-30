# Proof

Everything here is on Stellar **testnet** and has no real value. Each transaction was looked up on the
network, and its success or failure confirmed, before it was listed. The GitHub IDs are made-up numbers:
101 is Mina, 202 is Tunde, 303 is Ada, 505 is Ngozi, and 404 is Kofi, who has no wallet.

## Contract

|               |                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Contract      | [`CBA4SPLRH3JUMQAXHS65GS24UOVBPOW6ZRKMD4MFA4E3STR55XICM45J`](https://stellar.expert/explorer/testnet/contract/CBA4SPLRH3JUMQAXHS65GS24UOVBPOW6ZRKMD4MFA4E3STR55XICM45J)                                                                                                                                                                                                                                |
| Deployed in   | [`743f9f1630…`](https://stellar.expert/explorer/testnet/tx/743f9f16304d186b0696f2bbc7baea4f9f5fae509033064d722963327494d811)                                                                                                                                                                                                                                                                           |
| Code          | 23,826 bytes, SHA-256 `eb3172c7887a7018e91ac47e4813060e4b2b6931285d385d3281c895711b6076`                                                                                                                                                                                                                                                                                                               |
| Limits set in | XLM [`6e13001455…`](https://stellar.expert/explorer/testnet/tx/6e130014555b9645dcd1fad5e3d2c323a5fdf7c8f420292332963d9b7c3251d2), USDC [`80ab708abf…`](https://stellar.expert/explorer/testnet/tx/80ab708abf8315a6cf25adcb8da6bf3cd74117efb0e2045aa6cf121257a710f1), EURC [`af96cf917f…`](https://stellar.expert/explorer/testnet/tx/af96cf917f6766fbd6f978765e9e16f90b41a178f29bb6e57e62e28e4de46fca) |

`node scripts/deploy.ts` built and deployed it, then read back the code hash, roles and limits.

## A Tab, in XLM and in Circle's testnet USDC

| Step                                                                      | Transaction                                                                                                                                                                                                                                               | Read back from the contract                                     |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Link Tunde's wallet, signed by operator and wallet                        | [`72fb6ff3f2…`](https://stellar.expert/explorer/testnet/tx/72fb6ff3f2255066a5cf1521a7c56ab6dbfe29a59bfd7b371b4bfcb37252ba15)                                                                                                                              | Linked                                                          |
| Mina opens an XLM Tab                                                     | [`4b31586447…`](https://stellar.expert/explorer/testnet/tx/4b31586447359d2016a5962422d26bc8465c593aa9a3955e69d639779af92371)                                                                                                                              | Budget 200, per tip 20, per day 150                             |
| Mina opens a USDC Tab                                                     | [`14105f2eb8…`](https://stellar.expert/explorer/testnet/tx/14105f2eb8ca28d4f7e7a95db71f7dff6958bc96da219851b4b45216fea325a5)                                                                                                                              | Budget 15, per tip 5, per day 10                                |
| Tip Tunde 5 XLM                                                           | [`8d4ff1abc2…`](https://stellar.expert/explorer/testnet/tx/8d4ff1abc2d89be889d17cc5f3299e36217444c71e242e607e8560cbfc22c3be)                                                                                                                              | paid                                                            |
| Tip Tunde 1 USDC                                                          | [`ecdfc6ad96…`](https://stellar.expert/explorer/testnet/tx/ecdfc6ad967fabf5498c3118bf7fb43a15ec4050dc56009a45b36be89995494e)                                                                                                                              | paid                                                            |
| Raise the XLM per-tip cap, then tip 25                                    | [`8b60c23e93…`](https://stellar.expert/explorer/testnet/tx/8b60c23e93257fd7ffc717831b0dc87f0a4b3b8c1c2b6c1bdc780610c8130922) [`4100b32501…`](https://stellar.expert/explorer/testnet/tx/4100b325015daeb89068845f95f60d85b771bd0467241634971179b2649b8678) | Per tip 30; paid. 25 was refused before                         |
| Lower it, then tip 10                                                     | [`c46c82621d…`](https://stellar.expert/explorer/testnet/tx/c46c82621d881d3fc9eb0e2ce38b48b9dc6a22ab6e305ab92b56e0aedd093542) [`0735a1d238…`](https://stellar.expert/explorer/testnet/tx/0735a1d238a764629ff446fc5a3d138d0be7872aa2faba56978a446663878027) | Per tip 10; paid. 10.01 was refused                             |
| Remove it, then tip 40                                                    | [`9b66285437…`](https://stellar.expert/explorer/testnet/tx/9b6628543776812fdc8888fe7adfd579d3a03a8b1fcb212115aad147051437ed) [`c891b1cc0c…`](https://stellar.expert/explorer/testnet/tx/c891b1cc0c837b80e140f69628553f04d0e80baf8c2f544400e715689be4f56e) | Per tip none; paid                                              |
| Split 10 XLM between Tunde, Ada and Kofi                                  | [`f2b9fcb40c…`](https://stellar.expert/explorer/testnet/tx/f2b9fcb40c7057cbddad16cb5da54c640747dfffaca15fb466ddd3e1d39780f5)                                                                                                                              | paid, held, held                                                |
| Tip Ada 2 XLM; she has no wallet yet                                      | [`36bde366ce…`](https://stellar.expert/explorer/testnet/tx/36bde366ce11ff709edd8d6aa81ca048e168bc6833343683225970c190050b76)                                                                                                                              | held                                                            |
| Tip Ada 1 USDC; she has no wallet yet                                     | [`9934fbe4b9…`](https://stellar.expert/explorer/testnet/tx/9934fbe4b9c7fb4d0ff4c96ed3a8f81ae5a1b74f74e181caa9158553f79d29d2)                                                                                                                              | held                                                            |
| Link Ada's wallet                                                         | [`a79cbe773d…`](https://stellar.expert/explorer/testnet/tx/a79cbe773d012c5a6c44a4dfb18ca204296900bd910445373cd0cfb63c1b8c32)                                                                                                                              | Linked                                                          |
| Tunde's account, a stranger to these tips, triggers Ada's XLM claim       | [`94af7cad96…`](https://stellar.expert/explorer/testnet/tx/94af7cad968fdce1b81fc800ba41ed81f1ab3db657293d6a837194d2c6ab6bc8)                                                                                                                              | paid, paid                                                      |
| The same for Ada's USDC                                                   | [`92cf1c9edf…`](https://stellar.expert/explorer/testnet/tx/92cf1c9edffe9eab10b9d9602188dfecf16b8ee50f5ec46056c0402a078959e4)                                                                                                                              | paid                                                            |
| Link Ngozi's wallet, which has no USDC trustline, then tip 1 USDC         | [`400913583c…`](https://stellar.expert/explorer/testnet/tx/400913583c1b6741b848f65ed4477a21ce36d5056d57c1c6e306fce068758b35) [`e0a9f53033…`](https://stellar.expert/explorer/testnet/tx/e0a9f530339a4382b3d4b74b76bf1e2c2fff69ffc359c987bebef09a4285788f) | held. A claim was refused                                       |
| Ngozi adds the trustline, then the tip is claimed                         | [`6f2c4c9ffb…`](https://stellar.expert/explorer/testnet/tx/6f2c4c9ffbd912278d56751406f78e41c45a64beb3264bf3d379ed5728dc0651) [`e195cc771c…`](https://stellar.expert/explorer/testnet/tx/e195cc771c4ca70b5ae7ee75393f5a618f1277cdee92d3bd9b224e1e9a76c098) | paid                                                            |
| Mina tips Tunde 3 XLM directly, without the Tab                           | [`fc48a9da48…`](https://stellar.expert/explorer/testnet/tx/fc48a9da48f8088f29e4f44da38441e861e092f7f83f6f1a2f615e6956442668)                                                                                                                              | paid. Repeating the nonce: `Error(Contract, #12)`, DuplicateTip |
| **Over the cap:** a 12 XLM tip was prepared, then Mina set a cap of 10    | [`e0b113453b…`](https://stellar.expert/explorer/testnet/tx/e0b113453b679174f7e9f03a71ad2d1bd245252eeef2901e3bf83087d7e77eb0) [`ffc3061e06…`](https://stellar.expert/explorer/testnet/tx/ffc3061e0653d33e76c459d02fa4407f1e3dd023f3740ca1a796ae6c63fc53fc) | Failed on-chain with error 9, AbovePerTipCap                    |
| **After closing:** a 5 XLM tip was prepared, then Mina closed the XLM Tab | [`182b2ad37d…`](https://stellar.expert/explorer/testnet/tx/182b2ad37d658506b2f38642e6bde00b8cf0b267ccdd576568450819111da80a) [`c4a23ef777…`](https://stellar.expert/explorer/testnet/tx/c4a23ef77716e7fd80f6078625a2003a859a592be679a4e76d52242e5ab11b0c) | Tab: none. Failed on-chain with error 5, TabMissing             |
| Mina closes the USDC Tab                                                  | [`a52ad11920…`](https://stellar.expert/explorer/testnet/tx/a52ad1192061a8b1c683b383e76112115d75c20d90ab33a8698c560144ab3a69)                                                                                                                              | Tab: none. Both approvals read 0 and 0                          |

After these steps the contract counted 3.33 XLM and 0 USDC in escrow, and held 3.33 XLM: Kofi's share.

Refusals without a transaction were simulated. For the two marked in bold, the tip was simulated while it was
still allowed and sent after the change, so the contract refused it on the ledger.

## Refund

This uses a separate **test build**, [`CB6WG42IRL3N6PQX27GHKVMOYVHLVNCDVHWFV5B34J4HCSV7FW63ZWTB`](https://stellar.expert/explorer/testnet/contract/CB6WG42IRL3N6PQX27GHKVMOYVHLVNCDVHWFV5B34J4HCSV7FW63ZWTB), whose tips expire after 60 seconds instead of 30 days. Its
code (`a1e0a73e4f09a561…`) differs, and its metadata says `test_build`. The real contract has no such setting.

| Step                                                                   | Transaction                                                                                                                  | Read back from the contract                                                       |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Deploy the test build                                                  | [`96e7657cc5…`](https://stellar.expert/explorer/testnet/tx/96e7657cc578626aa665a52bf096b61045cfda4b3dfb15cf808c39c007d65f07) | Same limits                                                                       |
| Sam tips Kofi 7 XLM from a wallet                                      | [`7cfaee0a15…`](https://stellar.expert/explorer/testnet/tx/7cfaee0a153febb6652cf66aab4f726c33c72c04994207f1470fdeebb84a0cb3) | held. An early refund: `Error(Contract, #20)`, NotExpired                         |
| Commend's admin account, not Sam, triggers the refund after 60 seconds | [`ef76158b3c…`](https://stellar.expert/explorer/testnet/tx/ef76158b3c1a8f704f74433534601c95ac5f05870d7c5c5aade7beaca9476e62) | refunded, to the recorded address. A later claim: `Error(Contract, #19)`, NotHeld |

## Cost of `tip_from_tab`

From the transactions' own resource declarations, in USDC. The ten paid legs go to ten different wallets.
Limits were read from testnet on 28 December 2026; Stellar's docs give the same values for mainnet.

|                      | 1 leg, paid                                                                                                                  | 10 legs, paid                                                                                                                | 10 legs, held                                                                                                                | Limit       |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ----------- |
| Instructions         | 1,795,594 (0.4%)                                                                                                             | 7,575,695 (1.9%)                                                                                                             | 4,543,153 (1.1%)                                                                                                             | 400,000,000 |
| Entries touched      | 12 (3.0%)                                                                                                                    | 48 (12.0%)                                                                                                                   | 28 (7.0%)                                                                                                                    | 400         |
| Entries written      | 7 (3.5%)                                                                                                                     | 25 (12.5%)                                                                                                                   | 15 (7.5%)                                                                                                                    | 200         |
| Bytes read from disk | 232 (0.1%)                                                                                                                   | 1,276 (0.6%)                                                                                                                 | 116 (0.1%)                                                                                                                   | 200,000     |
| Bytes written        | 1,860 (1.4%)                                                                                                                 | 6,540 (5.0%)                                                                                                                 | 5,380 (4.1%)                                                                                                                 | 132,096     |
| Event bytes, about   | 908 (5.5%)                                                                                                                   | 6,884 (42.0%)                                                                                                                | 4,444 (27.1%)                                                                                                                | 16,384      |
| Transaction bytes    | 1,964 (1.5%)                                                                                                                 | 7,580 (5.7%)                                                                                                                 | 5,900 (4.5%)                                                                                                                 | 132,096     |
| Transaction          | [`96753937cf…`](https://stellar.expert/explorer/testnet/tx/96753937cfcf27f77786ca920429f9db3aec79c648a1650ace0e363060d9231c) | [`fa2d73191d…`](https://stellar.expert/explorer/testnet/tx/fa2d73191d2c0517b6e28dd8e43fe23b2e33d4116cce0978287caab89ee9f6e9) | [`58b9d3ffdc…`](https://stellar.expert/explorer/testnet/tx/58b9d3ffdc77719ef3ef5e0aa3c6021df48bdd2a84c3ee2f7df83c2c35f1937f) |             |
| Fee charged          | 0.0898 XLM                                                                                                                   | 0.8865 XLM                                                                                                                   | 0.8834 XLM                                                                                                                   |             |

The contract is 23,826 (18.2%) of the 131,072-byte limit. Nearly all of the fee is rent for keeping each
tip's record for 120 days, and the operator pays it.

## The worker

### Killed at every step, paid once

`pnpm test:crash` kills a real worker with SIGKILL at each step of PRD section 7, starts the normal worker
again and counts the `tip_sent` events for that tip. Each case tips 5 XLM from its own contract, on 28 December 2026.

| Killed after step            | Submission it left | Payments on-chain | Transaction                                                                                                                  |
| ---------------------------- | ------------------ | ----------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| 1. Lock taken, nothing built | none               | 1                 | [`d85c1b69a0…`](https://stellar.expert/explorer/testnet/tx/d85c1b69a0331d52242fba9d88a7e6b31c24f0217087012f51c2cf42d606fdaa) |
| 2. Signed, not saved         | none               | 1                 | [`f8b008b14e…`](https://stellar.expert/explorer/testnet/tx/f8b008b14ed9511caea0c8fce882449d27c24a5285c863215bffa8f171854aba) |
| 3. Saved, not sent           | pending            | 1                 | [`09f4ab5f1d…`](https://stellar.expert/explorer/testnet/tx/09f4ab5f1d6636039819b71ea37e88092b03655949e7af84bdc7cd83d3cc3a5c) |
| 4. Sent, no answer seen      | pending            | 1                 | [`f1bd37d833…`](https://stellar.expert/explorer/testnet/tx/f1bd37d8332e234cc9dbb1e0ddd9cc1346cf0e19c37c181a75d3126326bb4072) |
| 4. Confirmed, not recorded   | pending            | 1                 | [`5a1d97f011…`](https://stellar.expert/explorer/testnet/tx/5a1d97f0114fb1299c6d649c18b1893ff2aa1f2585baf9324d8196478de1fc3a) |
| 5. Recorded                  | succeeded          | 1                 | [`5f9f297ecb…`](https://stellar.expert/explorer/testnet/tx/5f9f297ecb0e891920bd29ee58fc072666dbf202cc987cde62e4e3a7014d7b6d) |

All six tips went to one wallet, which gained exactly 30 XLM.

### The demo, from empty volumes

`docker compose up` was ready 74 seconds after it started, with the image already built. The contract is
[`CCLZBFF4FP7CRORUM73LJFKD46VKDUXY3BNRKHN76GIZLMVVVFNRSSP4`](https://stellar.expert/explorer/testnet/contract/CCLZBFF4FP7CRORUM73LJFKD46VKDUXY3BNRKHN76GIZLMVVVFNRSSP4). The comments are simulated; the payments are not.

| Comment                                  | Result                   | Transaction                                                                                                                  |
| ---------------------------------------- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `/tip @tunde 5 XLM for the careful fix`  | paid                     | [`87849d003b…`](https://stellar.expert/explorer/testnet/tx/87849d003b5faab8cb92db3291cc99ab5566759e66314a089dc311b4f2b2ec42) |
| `/tip @kofi 3 XLM for the review`        | held; Kofi has no wallet | [`620cb54ba1…`](https://stellar.expert/explorer/testnet/tx/620cb54ba1dafae510847e70d69e1c74758fe73773eee543ccf99d0d314b2c88) |
| `/tip @ada 4 TUSD for catching the race` | paid                     | [`8c3f502990…`](https://stellar.expert/explorer/testnet/tx/8c3f502990c85ec9f2de4d55c848ddc13d8e0c923489e8235f38ddc00f24cc9e) |
| `/tip team 10 XLM`                       | paid, paid, held         | [`4b907e7fbe…`](https://stellar.expert/explorer/testnet/tx/4b907e7fbe8aa507e88ef85c7dd00b5fd4b85b3b2d73f50ff0e0e5784ad8774d) |

Deleting all 15 indexed events and running the indexer gave the same totals (`pnpm recount`).

### A refund nobody asked for

On the 60-second test build, contract [`CDP7BIBXFZKFWF3G4QRRABUHFSFRRU6EOKNPRZGI5MXQID7PJPIBF5OD`](https://stellar.expert/explorer/testnet/contract/CDP7BIBXFZKFWF3G4QRRABUHFSFRRU6EOKNPRZGI5MXQID7PJPIBF5OD), a 5 XLM tip was
held ([`e6f2dbf75e…`](https://stellar.expert/explorer/testnet/tx/e6f2dbf75ef2d2295b4a27d500562d6c7f4056d198dc521437fac332462f01e7)). The refund job did nothing before it expired, then
returned it ([`fbad8b201e…`](https://stellar.expert/explorer/testnet/tx/fbad8b201ecfa5a158856843744f14ba7bcfd44924c9ba24cff0fdad6a801adf)). The tipper's wallet gained exactly 5 XLM.

## A bug this run found

The first deployment, [`CBR2AVAMSTDXE7KTEDRLRYAUVF7KWWKWZ7QURPYGYO6ZZMXUOECTSOQH`](https://stellar.expert/explorer/testnet/contract/CBR2AVAMSTDXE7KTEDRLRYAUVF7KWWKWZ7QURPYGYO6ZZMXUOECTSOQH), could not close a Tab:
[`1e89c4daaa…`](https://stellar.expert/explorer/testnet/tx/1e89c4daaa122c9156a9d3f45c79868b77a3de965f9b77ba5c90b1d1bb512122). The owner's signature covered the current ledger number, which had
moved on when the transaction landed. It passed every test, because tests sign and run in the same ledger. The
contract above has the fix, and the test `a_signature_to_close_still_works_in_a_later_ledger` covers it.

## The website, 28 December 2026

One run of `pnpm --filter web test:e2e` from nothing: a new contract
([`CARJD4I5…F6TJ`](https://stellar.expert/explorer/testnet/contract/CARJD4I5AIVAUL25N5SYN34Y7ZWZICE3VL7NJIUNVD5D5XOXOW2NF6TJ)), new accounts, 13 browser tests
passed. A test signer answered in place of the wallet extension, through the messages that Varial (formerly Freighter)
uses. **No real wallet app has signed yet.**

### Limits changed four ways, and the next tip

| Change in Settings                              | Transaction                                                                                                                 | Next `/tip` | Result                                                                                                                            |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Raise the per-tip cap from 10 to 12 TUSD        | [`9ea9cc1d34`](https://stellar.expert/explorer/testnet/tx/9ea9cc1d3440d4da1351a02dc527a9991d5d2e3d958493dbea7b3a5721561ee9) | 12 TUSD     | Paid: [`30c9304367`](https://stellar.expert/explorer/testnet/tx/30c9304367c44df88c37f496f28be37f30ef875f78fd4ae31ba7fbe6965592fd) |
| Lower the daily cap to 19 TUSD, 18 already used | [`4ccbea264b`](https://stellar.expert/explorer/testnet/tx/4ccbea264b8745ac559e201f59a6462831984fc5a755d45ff51e6815dd0055eb) | 5 TUSD      | Refused, `AboveDailyCap`. No transaction                                                                                          |
| Remove both caps                                | [`dbb0304b93`](https://stellar.expert/explorer/testnet/tx/dbb0304b93d9af2bc992859c855605262e855718840e1143f3f5fa13debdc7e1) | 20 TUSD     | Paid: [`634332d5b7`](https://stellar.expert/explorer/testnet/tx/634332d5b7c29d3216a852f8733461d05cd29f7de614a3353ff52a55f5cd72c9) |
| Revoke                                          | [`ce035652bd`](https://stellar.expert/explorer/testnet/tx/ce035652bd3239ed8313b9b718aad35aaaf3b52e6c707d947b653870da515110) | 1 TUSD      | Refused, `TabMissing`. The allowance reads 0                                                                                      |

### A claim into an account that didn't exist

Account `GB7SYBJ6GDHLOY7UXB3DVAGIM2TA3J42DOCQDSOIOWO53CLR5FJYMJYX`. The RPC had no such account before.

1. Commend sponsors the account: [`7a28c26f4a`](https://stellar.expert/explorer/testnet/tx/7a28c26f4a3164e5f3dd5708848f3336cede5d20d8ad4dc4c1c101c2818ff1db)
2. The wallet, holding 0 XLM, links itself. Commend pays the fee: [`9d9c5e3cab`](https://stellar.expert/explorer/testnet/tx/9d9c5e3cab7ec8d430660860483b817413a172d2c68697a4c3568c803dcc96ed)
3. All three waiting tips, in XLM and TUSD, are claimed together: [`f144817239`](https://stellar.expert/explorer/testnet/tx/f144817239c920085f7919c41bc78ccbb252e216dc95c25ebbe0cca177bcac75)

### Other signatures from the browser

- Open a Tab, one signature: [`16926ef8c3`](https://stellar.expert/explorer/testnet/tx/16926ef8c33fba60993f6c60b1a860b4ac07e29ddd79d1360508978a01fadf9b)
- Tip from a wallet without a Tab, name hidden: [`ed48975a76`](https://stellar.expert/explorer/testnet/tx/ed48975a769aa2d455470436733dd4337cdc77052a8263ffcabc5c0294059f49)
- Change wallet at once, signed by the new and the old one: [`ec49d6d99c`](https://stellar.expert/explorer/testnet/tx/ec49d6d99cde4dfd6542cddf38ebbb7730a63f554c1a67df8432ffeca5955582)

The same calls made without a browser, against the contract at the top of this file: ask for the 48-hour switch
[`b55d3c84a7`](https://stellar.expert/explorer/testnet/tx/b55d3c84a740eb752c6e58f343b0a337a13b1b5bef067cff400eea11f7950b3a), and cancel it [`6cd9bc5282`](https://stellar.expert/explorer/testnet/tx/6cd9bc528227df4d06a62d9848b69550d40aeddc11de83865a71ea42d3e32da5). Finishing one takes 48 hours and wasn't run.

## QR tips, 28 December 2026

SDK keys paid these. **No phone wallet has paid one yet.**

### Paid while the worker was off

`pnpm test:deposits` sent six deposits with no worker running, and nothing was recorded. It started the worker, killed it once
all were paid, erased its saved position and started it again, so it read every deposit twice.

| Deposit                     | Transaction                                                                                                                 | Tips                                                                                                                           |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Payment                     | [`eda059b1ee`](https://stellar.expert/explorer/testnet/tx/eda059b1ee0ef5258b86cb5ca40697c052c0b0d09a610baf98eae2d4b02c62e0) | 1: [`f7a308cbaa`](https://stellar.expert/explorer/testnet/tx/f7a308cbaa0dff48a9f4652a6ec12381866eb6e6d258fdaf8680147d15996441) |
| Path payment, exact receive | [`e4a468fcf4`](https://stellar.expert/explorer/testnet/tx/e4a468fcf431fa91e6f36e0ed549ea89618fa5cf2f8e7e89f5cb91e93f7c3769) | 1: [`33e8af6ff0`](https://stellar.expert/explorer/testnet/tx/33e8af6ff0c1ee3b6de83c376d5ff9f1e499e3384fbb78e9069b28f4d84c7a7a) |
| Path payment, exact send    | [`c058fbe6a6`](https://stellar.expert/explorer/testnet/tx/c058fbe6a6edb7e537197f946c2f6071e7a653dfd58228e3d65d64308a0b7725) | 1: [`21f50b5027`](https://stellar.expert/explorer/testnet/tx/21f50b50274acc453fbe4b5567dc86df1a347ccd1be6086841b132ca83c4bbb5) |
| Payment to the address code | [`741994d0a6`](https://stellar.expert/explorer/testnet/tx/741994d0a63a8f4fd2d8ec9d96049540157637688ef713fe527dd071d47ca5ee) | 1: [`c0631df1d8`](https://stellar.expert/explorer/testnet/tx/c0631df1d87732edb4b88506fcd6797034aac3f0a1ca6686cfe113fe5cea43a7) |
| Contract transfer           | [`c54cdb4721`](https://stellar.expert/explorer/testnet/tx/c54cdb4721e54d575daf2afb102a1c189ea48b6a75483c7b4eea8852d0795e69) | 1: [`5e2fc97b65`](https://stellar.expert/explorer/testnet/tx/5e2fc97b65946c013ed407ac3deda082da44385fe164c0a91c56a2d34075b0c9) |
| Payment without a memo      | [`1f68d70b16`](https://stellar.expert/explorer/testnet/tx/1f68d70b1632d3d046de6e16e0a566a156cc08126d88589526032a9b877de852) | 0, recorded as unmatched                                                                                                       |

### From the page

In the browser tests, what the code on the screen says is read back from its picture, and then paid.

- A guest, name hidden, 5 XLM by path payment: [`778487ced8`](https://stellar.expert/explorer/testnet/tx/778487ced865d1b04950277272281ecf06c69030c4f5ab8959d54867db37df33)
- 5 TUSD to the address code: [`7389900eaa`](https://stellar.expert/explorer/testnet/tx/7389900eaac61b928c4b20161b9ce61c732698888456846783b005b462911e08)
- 0.05 XLM, below the minimum: [`0be95af439`](https://stellar.expert/explorer/testnet/tx/0be95af439ecc427a069192a8dda7b7e6e226d07dee779410a1d4a6c52f98a5e). No tip; the page explains it
- No memo: [`211371e950`](https://stellar.expert/explorer/testnet/tx/211371e9504a786db332875543d79c43dc88a21f2a3e1999662bd60db01ce08e). No tip
- After the code expired, 3 XLM where 2 were asked for: [`cfe0ed86e8`](https://stellar.expert/explorer/testnet/tx/cfe0ed86e80d7144391a9961e81d80065a8c2ef18fef8dfe4037acabc9fb8bda). A tip of 3 XLM

### Paying the contract directly (cut)

A transfer to the contract's `W…` address with an ID: [`8b16d72909`](https://stellar.expert/explorer/testnet/tx/8b16d729096f9dee9794b347a7e3c5a04908db864b5f402aaae868848f1502c4). The contract's balance rose by 5 XLM, the ID
appeared only in the token's event, and the tipjar recorded nothing. See PRD section 6.

## Leaderboards, 28 December 2026

### Every board, recounted from the contract's events

`apps/worker/recount.ts` deleted the indexed events of a demo, read them from Stellar again and added every board up from them.
The tips came from the browser tests: comments, a team split, claims, wallet payments and QR payments, some with a hidden name.
The contract knows no repositories or GitHub names, so those come from the database.

```
testnet, boards added up from 17 tips in the contract's events:
  given mina TUSD                          4 tips, 38               same
  given mina XLM                           5 tips, 20               same
  received ada TUSD                        1 tips, 4                same
  received ada XLM                         2 tips, 9                same
  received kofi TUSD                       1 tips, 2                same
  received kofi XLM                        2 tips, 7                same
  received mina XLM                        1 tips, 3                same
  received tunde TUSD                      3 tips, 33.5             same
  received tunde XLM                       7 tips, 58.75            same
  repositories mina/centre-court TUSD      5 tips, 39.5             same
  repositories mina/centre-court XLM       12 tips, 77.75           same
11 totals compared, 0 differences.
```

To check the check, one paid tip was marked as refunded in the demo's database. The recount reported 3 differences and exited
with 1. With the tip restored it reported 0.

### Refunded tips leave the boards

On the 60-second test build, contract `CDUF4QJLHDBCS4GGSQE3MADSGHP5ZCR4PID46TR4JUBYNZL4JVTKDX4S`, Kofi's two unclaimed tips expired and went
back: 4 XLM in [`9067521128`](https://stellar.expert/explorer/testnet/tx/9067521128a56057dac4b1566d8b01e1401833365a74132cdf097b46fed2c93b) and 3 XLM in [`0151d6d547`](https://stellar.expert/explorer/testnet/tx/0151d6d547248cd9cd494b9cd17ff2c456b95f230c12f834b66118d049a4e1c0). Kofi then had no line on any board, and the recount of 7 totals found 0 differences.

### Speed with 50,000 tips

`pnpm test:boards`, in a temporary Postgres on a laptop, over 20 reads:

| Query                                | Median, ms | Slowest, ms |
| ------------------------------------ | ---------- | ----------- |
| Repositories, 30 days                | 21         | 49          |
| Repositories, all time               | 100        | 108         |
| Received, all time                   | 64         | 75          |
| Given, all time, by value            | 52         | 60          |
| Received, all time, USDC, searched   | 51         | 59          |
| One repository                       | 101        | 114         |
| Has anything changed? (live updates) | 30         | 31          |

### A tip landing

[`screens/tip-landing.gif`](screens/tip-landing.gif) is a real testnet payment of 40 XLM by QR code. The page was not reloaded. Hash: `38969a1751ed75961e71e46eb517830e8c391247171098ac4704c823ce3e961f`.

## Phase 7: browser extension

Nothing here has been sent through real GitHub yet. That needs a signed-in person with an open Tab.

- **Saved GitHub pages, read-back and token limits**: `pnpm exec vitest run apps/extension apps/web/test/extension.test.ts`.
- **Both browsers**: `pnpm --filter extension test:browsers` loads each build in Chrome 154 and Firefox 162, under a content policy as strict as GitHub's.
  It presses Send twice and counts one request, loses an answer and sees the same request ID again, and goes through every panel state.
- **On github.com**, signed out: 9 buttons on [a pull request](https://github.com/withastro/astro/pull/13000), 32 on [an issue](https://github.com/sveltejs/svelte/issues/2870), none on lists.
  Going from a list to an issue, to the pull requests, into one and to its Commits tab stayed in one document, and nobody had two buttons on one comment.
- **Connecting**: the built extension and the built server made one `extension` session, 7 days long. "Disconnect all" removed it.
- **Manifest**: `storage`, `https://github.com/*` and the site's own address. `scripts/release-extension.sh` fails if a build asks for anything else.

### Signing in never worked against real GitHub

SvelteKit 3 refuses to redirect to another site unless the code allows it, so `/auth/github` answered 500. The demo has its own
sign-in page, which hid this. Found on 28 December, fixed, and covered by a test. The built server now answers 302 to `github.com/login/oauth/authorize`.

## Phase 8: before mainnet, 28 December 2026

This is the review and the preparation. The contract went to mainnet two days later: see [Mainnet](#mainnet-30-december-2026).

### Reviewing the contract as an attacker

For every function: who can call it, what if it is called twice, and what if the token call fails.

| Function                                               | Who                                      | Called twice                                                        | The token call fails                          |
| ------------------------------------------------------ | ---------------------------------------- | ------------------------------------------------------------------- | --------------------------------------------- |
| `open_tab`, `set_limits`, `close_tab`                  | The Tab's owner                          | `TabExists`; limits are replaced, today's count stays; `TabMissing` | Everything is undone                          |
| `tip`                                                  | The payer                                | `DuplicateTip`                                                      | Pulling fails: undone. Passing on fails: held |
| `tip_from_tab`                                         | The operator, inside the Tab's limits    | `DuplicateTip`                                                      | The same, for every leg together              |
| `link_wallet`, `request_relink`                        | The operator and the new wallet          | `WalletExists`, `RelinkPending`                                     | No token call                                 |
| `change_wallet`, `cancel_relink`                       | The current wallet (and the new one)     | Harmless; `RelinkNotReady`                                          | No token call                                 |
| `finish_relink`                                        | Anyone, after 48 hours                   | `RelinkNotReady`                                                    | No token call                                 |
| `claim`, `refund`                                      | Anyone, but only to the recorded address | `NotHeld`                                                           | Everything is undone                          |
| `set_token`, `set_paused`, `set_operator`, `set_admin` | The admin                                | Same result                                                         | No token call                                 |

| Finding                                                                                                                                                                                                                                                                                                                                                             | What was done                                                                                                                                                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **The contract bills its own rent to a stranger.** Below 30 days, the next caller pays to renew its code. On testnet the first call after deployment was charged 34.08 XLM ([`6e13001455…`](https://stellar.expert/explorer/testnet/tx/6e130014555b9645dcd1fad5e3d2c323a5fdf7c8f420292332963d9b7c3251d2)). On mainnet it could be someone opening a Tab, 90 days in | The worker renews it at 45 days. No call with a fee over 5 XLM is signed. Tests: `the worker renews the contract's code before any caller could be billed for it`, `nobody is asked to sign a call with an absurd fee` |
| Guests could create QR requests without limit, though the PRD sets one                                                                                                                                                                                                                                                                                              | 10 an hour for each address. Test: `a guest gets ten requests an hour, and only that address is slowed down`                                                                                                           |
| Many tiny tips could use up the operator's XLM, and nobody would notice                                                                                                                                                                                                                                                                                             | `/healthz` turns red below 5 XLM. Test: `an operator that is running out of XLM is red before tips start to fail`                                                                                                      |
| One key could serve both networks by mistake                                                                                                                                                                                                                                                                                                                        | The server doesn't start. Test: `no key or contract may serve twice, and the error names only the variables`                                                                                                           |
| A frozen token, the contract named as payer, and a refund to the contract itself had no test                                                                                                                                                                                                                                                                        | No fault found. Contract tests: `a_token_that_fails_undoes_the_whole_call`, `nobody_can_spend_the_escrow_by_naming_the_contract_as_payer`, `a_tip_refunded_to_the_contract_itself_takes_nothing_from_others`           |
| Filling the escrow cap blocks other held tips for 30 days                                                                                                                                                                                                                                                                                                           | Accepted and written down in `docs/SECURITY.md`                                                                                                                                                                        |

The contract's code didn't change, so what goes to mainnet is what was proven on testnet.

### The build

`node scripts/deploy.ts --mainnet --admin G…` builds the contract, stops unless it is the committed file, and sends nothing:

- SHA-256 `eb3172c7887a7018e91ac47e4813060e4b2b6931285d385d3281c895711b6076`, 23,826 bytes, without the `test_build` mark
- Uploading it to mainnet: 32.15 XLM, simulated, nearly all of it 120 days of rent

The same script deployed it to testnet again, as
[`CA35AFNA…6KTX`](https://stellar.expert/explorer/testnet/contract/CA35AFNAWSV34VORYT4VZYI7JQDDEEZXZ37EEXSWKPD4PDNPUXA76KTX), and read every setting back.

### Mainnet's issuers and servers

- USDC and EURC match Circle's own pages and `circle.com/.well-known/stellar.toml` character by character. Horizon gives the same token contract IDs.
- `mainnet.sorobanrpc.com` and `horizon.stellar.org` answered 113 requests in 45 seconds, about the worker's busiest pace, and refused none.

### Networks stay apart

`apps/worker/test/isolation.test.ts` fills both networks with the same people, comment, memo, tip IDs and hashes, runs everything the
worker does on one, and compares every row of the other. It runs in both directions. Further tests: a signature for testnet is
refused on mainnet, each network signs with its own operator, and a sponsorship on one leaves the other unused.
`pnpm --filter web test:e2e` pictured the mainnet look on every screen where money moves (`docs/screens/mainnet-*`).

## Phase 9: a clean clone, 28 December 2026

An empty folder in an empty Docker daemon: no cached images, no `.env`. Only the commands under "How to run" in the README were
used. The clone came from the local repository, because nothing was public yet.

| Seconds | What happened                                                                                                                      |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| 0       | `git clone`, then `docker compose up --build`                                                                                      |
| 144     | The image is built and the site answers                                                                                            |
| 188     | The demo's contract is deployed and its sample tips are paid or held                                                               |
| 188     | `/tip @tunde 5 XLM for a clean clone` posted on the practice thread                                                                |
| 207     | Paid: [`2bc1fa90ea…`](https://stellar.expert/explorer/testnet/tx/2bc1fa90ea161f107d44a66d4d19f38f972dd08f9b7146553739500fcc8a81ce) |

The demo deployed [`CDCGPEZZ…7ZZ4I`](https://stellar.expert/explorer/testnet/contract/CDCGPEZZTBVNA6VBLSFJOBYRS3K2QKPHQVXXYFJRTDPA7QX7MHN7ZZ4I) for itself.

On the same day the whole Git history was searched for Stellar seeds, private keys, GitHub tokens and every secret in the local `.env`. None were found.

## Real GitHub, 28 December 2026

On [a public pull request](https://github.com/Stellar-Shelter/StellarShelter/pull/1) by @Lex-Studios, with Commend's GitHub App installed. @Xoulomon wrote the comments. The money
came from a throwaway testnet wallet whose Tab was opened with the Stellar CLI, not in the website: 40 XLM, at most 10 per tip and 30 per day.
The server ran the build of 28 December, 16:52 UTC+1, from this machine through a tunnel.

| Comment                                                                                                                             | Result                                                                          | Transaction                                                                                                                                                                                                                                                        |
| ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [`/tip @Lex-Studios 5 XLM for the README update`](https://github.com/Stellar-Shelter/StellarShelter/pull/1#issuecomment-8159129382) | No Tab yet: the bot asked for one after 6 seconds and kept the tip              |                                                                                                                                                                                                                                                                    |
| The Tab is opened                                                                                                                   | The waiting tip went out 17 seconds later. Held: the receiver has no wallet yet | Tab [`dd43c8b3c6…`](https://stellar.expert/explorer/testnet/tx/dd43c8b3c659f29ebd4ee3e4d7e74008d239d90e97c9597acc6099446e9e4c21), tip [`e924c7600f…`](https://stellar.expert/explorer/testnet/tx/e924c7600f9904c99e0bfa6176f8a0126331331b67188f219d41b81affe31ab4) |
| [`/tip @Lex-Studios 3 XLM for sticking with it`](https://github.com/Stellar-Shelter/StellarShelter/pull/1#issuecomment-8159159206)  | Held                                                                            | [`91f5c7e42f…`](https://stellar.expert/explorer/testnet/tx/91f5c7e42ff18d2a80ee54c90145a5d32085caf220558da61b9171fb94902a9e)                                                                                                                                       |
| [`/tip @Lex-Studios 12 XLM`](https://github.com/Stellar-Shelter/StellarShelter/pull/1#issuecomment-8159159243)                      | Refused: over the limit of 10 per tip                                           | None sent                                                                                                                                                                                                                                                          |
| [`/tip team 2 XLM`](https://github.com/Stellar-Shelter/StellarShelter/pull/1#issuecomment-8159159352)                               | Held. The team was one person, because nobody has reviewed it                   | [`6405c97edd…`](https://stellar.expert/explorer/testnet/tx/6405c97eddd86a1454bb2c1e0f345744ad1540ea72b7c0890ec06858414673e5)                                                                                                                                       |

The last three were posted at the same moment. The thread has [one bot comment](https://github.com/Stellar-Shelter/StellarShelter/pull/1#issuecomment-8159132999) with four lines. The contract shows three
held tips and 30 XLM left in the Tab.

On 29 December @Lex-Studios signed in with GitHub on the site, and a new wallet was set up, linked and paid. The operator created the account
[`9474923a6f…`](https://stellar.expert/explorer/testnet/tx/9474923a6f1b826dde77cd227f7adaa42c92a3a2dbda160c0b6d0aebab1938e3), the wallet was linked [`3e3d2bc8a7…`](https://stellar.expert/explorer/testnet/tx/3e3d2bc8a77a20c188fc7b4468fec2204fc54149cf016020d4c453fc077cde77),
and one transaction claimed all three tips, 10 XLM: [`e9ac50f130…`](https://stellar.expert/explorer/testnet/tx/e9ac50f130baa4ea098b8b8d205bb79572d6fdc3cc33fcfc842d23cf3e451eaf). The wallet then agreed to hold USDC and EURC.
The bot's comment changed to "Paid" by itself.

Then [`/tip @Lex-Studios 1 XLM for claiming first`](https://github.com/Stellar-Shelter/StellarShelter/pull/1#issuecomment-8181837001) was paid
straight to that wallet, on the ledger 14 seconds after the comment: [`b027f73e1c…`](https://stellar.expert/explorer/testnet/tx/b027f73e1c8d281ca5fd9a1079ddf84f9bb7185aabac48f025ded87356146fef).

On the hosted site, https://web-production-bac01006.up.railway.app, on 29 December:

- [`/tip @Lex-Studios 1 XLM`](https://github.com/Stellar-Shelter/StellarShelter/pull/1#issuecomment-8192325520) was paid 14 seconds after the comment: [`bb997680a7…`](https://stellar.expert/explorer/testnet/tx/bb997680a70e5a1c0cdbb4acd228c2262a9a6f2e7b848898c4143f7de412004d).
- A guest's QR tip of 1 XLM, paid from a test key: deposit [`0ca020e3f6…`](https://stellar.expert/explorer/testnet/tx/0ca020e3f6193a2d86f8b9dfd345b969e285bb9c9e09905993e5a681826cd188), paid out in [`9fd3002ec5…`](https://stellar.expert/explorer/testnet/tx/9fd3002ec5ee36f82c143731af2b4093face1e2865ead00a3ba9cfe3366b0516).

Not shown yet: a team of two or more, and a refusal for someone who didn't contribute.

## Mainnet, 30 December 2026

The contract is [`CBITKHSSRPVZQZ4KS2AQQBCLF2YI3RQ7AJJJGGDDKU7GLINA2UVR6OIF`](https://stellar.expert/explorer/public/contract/CBITKHSSRPVZQZ4KS2AQQBCLF2YI3RQ7AJJJGGDDKU7GLINA2UVR6OIF).

| Step                         | Signed by          | Transaction                                                                                                                 |
| ---------------------------- | ------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| Upload the code              | Operator           | [`d1b8540960…`](https://stellar.expert/explorer/public/tx/d1b8540960890cda04cb020331290e63bc563f58716a69820a5a0bfc6421fb8b) |
| Deploy                       | Operator           | [`09e40b4872…`](https://stellar.expert/explorer/public/tx/09e40b4872214bc6fa4731bfa5e1a6e1044b425b09765089ad7463fdf6ee4311) |
| List XLM                     | Admin, in a wallet | [`dbbad9ff33…`](https://stellar.expert/explorer/public/tx/dbbad9ff33f423e60fcb19d3b953dea2bc547e6e56b9b9abfc464de76af4d366) |
| List USDC                    | Admin, in a wallet | [`59076ab40a…`](https://stellar.expert/explorer/public/tx/59076ab40af330f258a29cee6bc4422d7a9c29df6ea0e08f7a88106fd9c3907e) |
| List EURC                    | Admin, in a wallet | [`30180a24ce…`](https://stellar.expert/explorer/public/tx/30180a24ce121671d7bb3ba684bd06926ea47e97be09ec0541ae5c2229b6ddfb) |
| Deposit account accepts USDC | Deposit key        | [`9b55b69443…`](https://stellar.expert/explorer/public/tx/9b55b694430b62a7a00d535d61c7a12ee40b870b082cc89e978d15f33564ed9b) |
| Deposit account accepts EURC | Deposit key        | [`5e8be714df…`](https://stellar.expert/explorer/public/tx/5e8be714df9f3ef2357307a8e13082da567c667bb77ecebf6c982e03b475f024) |

`node scripts/deploy.ts --mainnet --admin G… --check C…` then read everything back: the code is
`eb3172c7887a7018e91ac47e4813060e4b2b6931285d385d3281c895711b6076`, the roles are right, it isn't paused, nothing is held, and all three
currencies have the limits in PRD section 6.

- The upload and deployment cost the operator 28.01 XLM.
- The first upload never reached a ledger and cost nothing. The Stellar CLI offered a fee of 100 stroops while others paid 200. The script now offers up to 100,000.

The same day the live site was connected to it, and `/healthz` reported both networks as ok. Then, with real money:

| Step                                                             | Ledger   | Transaction                                                                                                                 |
| ---------------------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------- |
| A wallet is linked to @Lex-Studios                               | 66266682 | [`ffae6b9623…`](https://stellar.expert/explorer/public/tx/ffae6b9623c8afbb3db2ad5e90aee7d7bb9e1a255e0f72182c697c0db576e2fc) |
| 1 XLM to @Lex-Studios, paid at once from a wallet in the browser | 66266716 | [`28e0413fe0…`](https://stellar.expert/explorer/public/tx/28e0413fe05292587ce4a7d2e234732916c212bae3884e91470bf48b21461bc6) |

The ledger shows 1 XLM leaving the payer, passing through the contract and arriving in the linked wallet. The fee was 0.1064236 XLM, and the contract held
nothing afterwards. The [receipt](https://web-production-bac01006.up.railway.app/mainnet/tip/2f627f3f-d74c-46cf-9634-fc64ca037cc8) says the same.

**Not shown yet on mainnet:** a tip from a Tab, a held tip and its claim, a refund, a limit change, a revoke and a QR tip.
