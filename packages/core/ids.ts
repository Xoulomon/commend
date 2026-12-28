import { createHash } from 'node:crypto';
import type { NetworkName } from './networks.ts';

/** Fixed width, so that comment 1, command 23 can't read the same as comment 12, command 3. */
function number(value: number | bigint): Buffer {
  const bytes = Buffer.alloc(8);
  bytes.writeBigUInt64BE(BigInt(value));
  return bytes;
}

/** The on-chain ID of a tip made by a comment. A repeat gives the same ID, which is refused. */
export function commentTipId(
  network: NetworkName,
  commentId: number,
  commandIndex: number,
  receiverId: number,
): string {
  return createHash('sha256')
    .update('comment')
    .update(network)
    .update(number(commentId))
    .update(number(commandIndex))
    .update(number(receiverId))
    .digest('hex');
}

/** The nonce of a QR tip. One payment always gives the same one, so it can be sent on only once. */
export const depositNonce = (network: NetworkName, operationId: string): string =>
  createHash('sha256')
    .update('deposit')
    .update(network)
    .update(number(BigInt(operationId)))
    .digest('hex');
