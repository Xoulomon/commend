import { error } from '@sveltejs/kit';
import { open } from '#lib/server/app.ts';
import { readReceipt } from '#lib/server/receipt.ts';
import { explorerUrl } from '@commend/core/networks';
import { isLinked } from '#lib/server/views.ts';

export async function load({ params, locals }) {
  const running = open(params.network);
  const receipt = await readReceipt(running, params.id);
  if (!receipt) error(404, 'There is no such tip on this network.');
  const { receiverGithubId, ...shown } = receipt;
  const isMine = receiverGithubId === locals.user?.githubId;
  const { txHash } = receipt.tip;
  return {
    receipt: shown,
    isMine,
    hasWallet: isMine && (await isLinked(running.db, params.network, receiverGithubId)) > 0,
    links: {
      tx: txHash && explorerUrl(params.network, 'tx', txHash),
      contract: explorerUrl(params.network, 'contract', receipt.contractId),
    },
  };
}
