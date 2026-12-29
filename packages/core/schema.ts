import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { NETWORK_NAMES, type NetworkName } from './networks.ts';

export const networkName = pgEnum('network', NETWORK_NAMES);
export const sessionKind = pgEnum('session_kind', ['web', 'extension']);
export const commandSource = pgEnum('command_source', ['comment', 'web', 'qr']);
export const tipState = pgEnum('tip_state', [
  'received',
  'verifying',
  'awaiting_tab',
  'awaiting_merge',
  'awaiting_signature',
  'awaiting_deposit',
  'submitting',
  'held',
  'paid',
  'refunded',
  'failed',
  'rejected',
  'cancelled',
]);
/** `prepared` is waiting for someone's wallet, and may never be sent. */
export const submissionStatus = pgEnum('submission_status', [
  ...(['prepared', 'pending', 'succeeded', 'failed'] as const),
]);

/** Money in base units: 39 digits hold any i128. */
const amount = () => numeric({ precision: 39, scale: 0, mode: 'bigint' });
const time = () => timestamp({ withTimezone: true });
const createdAt = () => time().notNull().defaultNow();
const network = () => networkName().notNull();
const githubId = () => bigint({ mode: 'number' });

export const users = pgTable('users', {
  id: uuid().primaryKey().defaultRandom(),
  githubId: githubId().notNull().unique(),
  login: text().notNull(),
  avatarUrl: text(),
  githubCreatedAt: time(),
  githubTokenEncrypted: text(),
  githubRefreshTokenEncrypted: text(),
  githubTokenExpiresAt: time(),
  deletedAt: time(),
});

export const sessions = pgTable('sessions', {
  tokenHash: text().primaryKey(),
  userId: uuid()
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  kind: sessionKind().notNull(),
  expiresAt: time().notNull(),
});

/** One row for each time someone pressed Send in the extension, written before the comment is posted.
 * A second press, or a retry after a lost answer, finds it and posts nothing. */
export const extensionPosts = pgTable(
  'extension_posts',
  {
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** Made up by the extension, once per tip. */
    requestId: uuid().notNull(),
    /** Null while GitHub hasn't confirmed it, which may stay so after a crash. */
    commentUrl: text(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.requestId] })],
);

export const installations = pgTable('installations', {
  githubInstallationId: githubId().primaryKey(),
  accountLogin: text().notNull(),
  suspendedAt: time(),
});

export const repos = pgTable('repos', {
  id: uuid().primaryKey().defaultRandom(),
  githubRepoId: githubId().notNull().unique(),
  installationId: githubId().references(() => installations.githubInstallationId),
  owner: text().notNull(),
  name: text().notNull(),
  isPrivate: boolean().notNull(),
  network: network().default('testnet'),
  /** A comment written before this meant the other network's money. */
  networkChangedAt: time(),
  defaultCurrency: text().notNull().default('XLM'),
});

export const webhookDeliveries = pgTable('webhook_deliveries', {
  deliveryId: text().primaryKey(),
  event: text().notNull(),
  /** Emptied once processed, because it can quote a private repository. */
  payload: jsonb().notNull(),
  receivedAt: createdAt(),
  processedAt: time(),
});

/** A copy of on-chain state. The contract is the authority. */
export const tabs = pgTable(
  'tabs',
  {
    id: uuid().primaryKey().defaultRandom(),
    network: network(),
    /** From the contract. That person may not have signed in here yet. */
    githubId: githubId().notNull(),
    ownerAddress: text().notNull(),
    currency: text().notNull(),
    remaining: amount().notNull(),
    perTipCap: amount(),
    dailyCap: amount(),
    liveUntilLedger: integer().notNull(),
    closedAt: time(),
  },
  (t) => [unique().on(t.network, t.ownerAddress, t.currency)],
);

export const walletLinks = pgTable(
  'wallet_links',
  {
    network: network(),
    githubId: githubId().notNull(),
    address: text().notNull(),
    relinkAddress: text(),
    relinkReadyAt: time(),
  },
  (t) => [primaryKey({ columns: [t.network, t.githubId] })],
);

export const commands = pgTable(
  'commands',
  {
    id: uuid().primaryKey().defaultRandom(),
    network: network(),
    source: commandSource().notNull(),
    commentId: githubId(),
    commandIndex: integer(),
    repoId: uuid()
      .notNull()
      .references(() => repos.id),
    threadNumber: integer().notNull(),
    /** "@login" or "team", as typed. Tips are created once GitHub says who that is. */
    target: text(),
    /** For comments only, where GitHub shows the author anyway. */
    tipperUserId: uuid().references(() => users.id),
    currency: text().notNull(),
    /** Null, like the target, only when the command couldn't be read. */
    total: amount(),
    note: text(),
    /** Why no tip could be created at all. Otherwise the reason is on the tip. */
    errorCode: text(),
    createdAt: createdAt(),
  },
  (t) => [
    unique().on(t.network, t.commentId, t.commandIndex),
    index().on(t.tipperUserId, t.createdAt),
    index().on(t.repoId, t.threadNumber),
    check(
      'comment_commands_are_complete',
      sql`${t.source} <> 'comment' or num_nulls(${t.commentId}, ${t.commandIndex}, ${t.tipperUserId}) = 0`,
    ),
    check(
      'only_refused_commands_lack_a_total',
      sql`${t.errorCode} is not null or (${t.total} is not null and (${t.source} <> 'comment' or ${t.target} is not null))`,
    ),
    check(
      'only_comment_commands_store_a_tipper',
      sql`${t.source} = 'comment' or ${t.tipperUserId} is null`,
    ),
  ],
);

export const submissions = pgTable(
  'submissions',
  {
    id: uuid().primaryKey().defaultRandom(),
    network: network(),
    kind: text().notNull(),
    /** The wallet that signs. Null for the operator's own. */
    signer: text(),
    /** Whose wallet or Tab this changes. Never set for a tip, which could be a hidden one. */
    githubId: githubId(),
    txHash: text().notNull(),
    envelope: text().notNull(),
    validUntil: time().notNull(),
    status: submissionStatus().notNull().default('pending'),
    ledger: integer(),
    createdAt: createdAt(),
  },
  (t) => [unique().on(t.network, t.txHash)],
);

export const tips = pgTable(
  'tips',
  {
    id: uuid().primaryKey().defaultRandom(),
    network: network(),
    chainTipId: text(),
    commandId: uuid()
      .notNull()
      .references(() => commands.id),
    submissionId: uuid().references(() => submissions.id),
    tipperUserId: uuid().references(() => users.id),
    hidden: boolean().notNull().default(false),
    receiverGithubId: githubId().notNull(),
    /** They deleted their account after this tip. A later tip brings their name back, but not here. */
    receiverDeleted: boolean().notNull().default(false),
    amount: amount().notNull(),
    usdCents: bigint({ mode: 'bigint' }),
    reason: text(),
    state: tipState().notNull(),
    errorCode: text(),
    /** The cap that stopped it and what was left, as they were then. For the reply. */
    errorLimit: amount(),
    errorLeft: amount(),
    expiresAt: time(),
    createdAt: createdAt(),
  },
  (t) => [
    unique().on(t.network, t.chainTipId),
    index().on(t.network, t.state, t.createdAt),
    index().on(t.network, t.receiverGithubId),
    index().on(t.commandId),
    check('tip_amount_is_positive', sql`${t.amount} > 0`),
    // What isn't stored can't leak.
    check('hidden_tips_store_no_tipper', sql`not ${t.hidden} or ${t.tipperUserId} is null`),
  ],
);

export const tipEvents = pgTable(
  'tip_events',
  {
    id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    tipId: uuid()
      .notNull()
      .references(() => tips.id),
    fromState: tipState(),
    toState: tipState().notNull(),
    detail: text(),
    at: createdAt(),
  },
  (t) => [index().on(t.tipId)],
);

export const depositRequests = pgTable(
  'deposit_requests',
  {
    id: uuid().primaryKey().defaultRandom(),
    network: network(),
    tipId: uuid()
      .notNull()
      .references(() => tips.id),
    memo: text().notNull(),
    expectedAmount: amount().notNull(),
    refundAddress: text(),
    shownUntil: time().notNull(),
  },
  (t) => [unique().on(t.network, t.memo)],
);

/** Money that reached the deposit account. Who sent it is left out on purpose: the operation leads
 * to it on the public ledger, and what isn't stored here can't leak. */
export const deposits = pgTable(
  'deposits',
  {
    id: uuid().primaryKey().defaultRandom(),
    network: network(),
    operationId: text().notNull(),
    memo: text(),
    currency: text().notNull(),
    amount: amount().notNull(),
    /** Null when it matched no request. Then nobody is guessed, and a person has to look at it. */
    matchedTipId: uuid().references(() => tips.id),
    createdAt: createdAt(),
  },
  (t) => [
    // One contract call can deliver several currencies.
    unique().on(t.network, t.operationId, t.currency),
    index().on(t.network, t.memo),
    index().on(t.matchedTipId),
  ],
);

export const chainEvents = pgTable(
  'chain_events',
  {
    network: network(),
    eventId: text().notNull(),
    ledger: integer().notNull(),
    type: text().notNull(),
    data: jsonb().notNull(),
  },
  (t) => [primaryKey({ columns: [t.network, t.eventId] })],
);

export const cursors = pgTable(
  'cursors',
  {
    network: network(),
    stream: text().notNull(),
    position: text().notNull(),
  },
  (t) => [primaryKey({ columns: [t.network, t.stream] })],
);

export const threadComments = pgTable(
  'thread_comments',
  {
    repoId: uuid()
      .notNull()
      .references(() => repos.id),
    threadNumber: integer().notNull(),
    githubCommentId: githubId().notNull(),
  },
  (t) => [primaryKey({ columns: [t.repoId, t.threadNumber] })],
);

/** The key allows one sponsorship per GitHub account per network. */
export const sponsorships = pgTable(
  'sponsorships',
  {
    network: network(),
    githubId: githubId().notNull(),
    address: text().notNull(),
    /** The XLM lent for reserves, which counts towards the daily limit. */
    reserve: amount().notNull(),
    txHash: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.network, t.githubId] })],
);

export const jobs = pgTable(
  'jobs',
  {
    id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    kind: text().notNull(),
    /** Stops the same work from being queued twice. */
    key: text().notNull().unique(),
    /** The network is null for work that belongs to no single one. */
    payload: jsonb()
      .$type<{ network: NetworkName | null } & Record<string, string | null>>()
      .notNull(),
    runAt: createdAt(),
    attempts: integer().notNull().default(0),
    lockedUntil: time(),
    lastError: text(),
  },
  (t) => [index().on(t.runAt)],
);

export const workerHeartbeats = pgTable('worker_heartbeats', {
  worker: text().primaryKey(),
  at: time().notNull(),
});
