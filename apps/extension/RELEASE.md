Tip the people behind open source, on any issue or pull request, without leaving GitHub. Press **Tip** beside a name, pick an amount and send.

## Install

Full steps, with copy buttons: APP_URL/extension

**Chrome, Brave or Edge**

1. Download `commend-extension-1.0.0-chrome.zip` and unzip it. Keep the folder.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Press **Load unpacked** and choose the unzipped folder.

**Firefox 128 or later**

1. Download `commend-extension-1.0.0-firefox.zip`. Leave it zipped.
2. Open `about:debugging#/runtime/this-firefox`.
3. Press **Load Temporary Add-on** and choose the zip. Firefox removes it when you close the browser.

It is not in the browser stores yet.

## Try it with play money

1. Connect it at APP_URL/extension/connect
2. Open a testnet Tab at APP_URL/testnet/settings/sending
3. Open the sample pull request and press **Tip**: TEST_PULL_URL

It needs real GitHub, so it works with the live site and not with the local demo.

## What it can do

- Post a `/tip` comment as you, and read your limits and the tips in the open thread.
- Store its connection until you close the browser, for at most 7 days.

## What it can't do

- Sign with your wallet, move money itself or change your limits. The contract enforces those.
- Read other sites. It asks for storage, `github.com` and Commend's own address, and nothing else.

Compare your download with `SHA256SUMS`.
