import { Client } from '@elastic/elasticsearch';
import type { EmailStatus } from '@prisma/client';
import Redis from 'ioredis';
import { config } from '../config/env';
import { prisma } from '../config/database';

export const EMAIL_INDEX_NAME = 'reachinbox-emails';
const REINDEX_PENDING_KEY = 'reachinbox:es:reindex_pending';

export interface IndexedEmailDocument {
  id: string;
  userId: string;
  campaignId: string | null;
  senderAccountId: string | null;
  senderEmail: string | null;
  recipientEmail: string;
  recipientName: string | null;
  subject: string;
  bodyText: string | null;
  bodyHtml: string;
  status: EmailStatus;
  scheduledAt: string;
  sentAt: string | null;
  failedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SearchEmailsQuery {
  q?: string;
  status?: EmailStatus;
  campaignId?: string;
  page: number;
  limit: number;
}

let esClient: Client | null = null;
let esRedis: Redis | null = null;

export function getElasticsearchClient(): Client {
  if (!esClient) {
    esClient = new Client({ node: config.elasticsearch.url });
  }
  return esClient;
}

function getEsRedis(): Redis {
  if (!esRedis) {
    esRedis = new Redis({
      host: config.redis.host,
      port: config.redis.port,
      password: config.redis.password || undefined,
    });
  }
  return esRedis;
}

export async function closeElasticsearchClients(): Promise<void> {
  if (esClient) {
    await esClient.close();
    esClient = null;
  }
  if (esRedis && esRedis.status !== 'end') {
    await esRedis.quit();
    esRedis = null;
  }
}

export async function ensureEmailIndex(
  indexName = EMAIL_INDEX_NAME,
  client: Client = getElasticsearchClient(),
): Promise<void> {
  const exists = await client.indices.exists({ index: indexName });
  if (exists) {
    return;
  }

  try {
    await client.indices.create({
      index: indexName,
      mappings: {
        properties: {
          id: { type: 'keyword' },
          userId: { type: 'keyword' },
          campaignId: { type: 'keyword' },
          senderAccountId: { type: 'keyword' },
          senderEmail: { type: 'keyword' },
          recipientEmail: { type: 'text', fields: { keyword: { type: 'keyword' } } },
          recipientName: { type: 'text' },
          subject: { type: 'text' },
          bodyText: { type: 'text' },
          bodyHtml: { type: 'text' },
          status: { type: 'keyword' },
          scheduledAt: { type: 'date' },
          sentAt: { type: 'date' },
          failedAt: { type: 'date' },
          createdAt: { type: 'date' },
          updatedAt: { type: 'date' },
        },
      },
    });
  } catch (error) {
    const errStr = error instanceof Error ? error.message : String(error);
    if (!errStr.includes('resource_already_exists_exception')) {
      throw error;
    }
  }
}

export function toIndexedDocument(email: {
  id: string;
  userId: string;
  campaignId: string | null;
  senderAccountId: string | null;
  recipientEmail: string;
  recipientName: string | null;
  subject: string;
  bodyText: string | null;
  bodyHtml: string;
  status: EmailStatus;
  scheduledAt: Date;
  sentAt: Date | null;
  failedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  senderAccount?: { email: string } | null;
}): IndexedEmailDocument {
  return {
    id: email.id,
    userId: email.userId,
    campaignId: email.campaignId,
    senderAccountId: email.senderAccountId,
    senderEmail: email.senderAccount?.email ?? null,
    recipientEmail: email.recipientEmail,
    recipientName: email.recipientName,
    subject: email.subject,
    bodyText: email.bodyText,
    bodyHtml: email.bodyHtml,
    status: email.status,
    scheduledAt: email.scheduledAt.toISOString(),
    sentAt: email.sentAt ? email.sentAt.toISOString() : null,
    failedAt: email.failedAt ? email.failedAt.toISOString() : null,
    createdAt: email.createdAt.toISOString(),
    updatedAt: email.updatedAt.toISOString(),
  };
}

export async function indexScheduledEmail(
  doc: IndexedEmailDocument,
  indexName = EMAIL_INDEX_NAME,
  client: Client = getElasticsearchClient(),
): Promise<void> {
  await ensureEmailIndex(indexName, client);
  await client.index({
    index: indexName,
    id: doc.id,
    document: doc,
    refresh: 'wait_for',
  });
}

export async function indexScheduledEmailSafe(
  emailId: string,
  indexName = EMAIL_INDEX_NAME,
  client: Client = getElasticsearchClient(),
  redis: Redis = getEsRedis(),
): Promise<boolean> {
  try {
    const email = await prisma.scheduledEmail.findUnique({
      where: { id: emailId },
      include: { senderAccount: { select: { email: true } } },
    });
    if (!email) {
      return false;
    }
    await indexScheduledEmail(toIndexedDocument(email), indexName, client);
    await redis.srem(REINDEX_PENDING_KEY, emailId);
    return true;
  } catch (error) {
    console.error('[Elasticsearch] Failed to index email, queuing for reindex:', error);
    await redis.sadd(REINDEX_PENDING_KEY, emailId).catch(() => undefined);
    return false;
  }
}

export async function getPendingReindexIds(
  redis: Redis = getEsRedis(),
): Promise<string[]> {
  return redis.smembers(REINDEX_PENDING_KEY);
}

export async function reindexEmails(
  options: {
    userId?: string;
    onlyPending?: boolean;
    indexName?: string;
    client?: Client;
    redis?: Redis;
  } = {},
): Promise<{ indexed: number; failed: number }> {
  const indexName = options.indexName ?? EMAIL_INDEX_NAME;
  const client = options.client ?? getElasticsearchClient();
  const redis = options.redis ?? getEsRedis();

  await ensureEmailIndex(indexName, client);

  const pendingIds = options.onlyPending ? await getPendingReindexIds(redis) : null;
  if (pendingIds && pendingIds.length === 0) {
    return { indexed: 0, failed: 0 };
  }

  const emails = await prisma.scheduledEmail.findMany({
    where: {
      ...(options.userId && { userId: options.userId }),
      ...(pendingIds && { id: { in: pendingIds } }),
    },
    include: { senderAccount: { select: { email: true } } },
  });

  if (emails.length === 0) {
    return { indexed: 0, failed: 0 };
  }

  const operations = emails.flatMap((email) => [
    { index: { _index: indexName, _id: email.id } },
    toIndexedDocument(email),
  ]);

  const bulkResult = await client.bulk({ operations, refresh: 'wait_for' });
  let indexed = 0;
  let failed = 0;

  for (let i = 0; i < bulkResult.items.length; i += 1) {
    const item = bulkResult.items[i]?.index;
    const emailId = emails[i]?.id;
    if (item && !item.error && emailId) {
      indexed += 1;
      await redis.srem(REINDEX_PENDING_KEY, emailId);
    } else {
      failed += 1;
    }
  }

  return { indexed, failed };
}

export async function searchUserEmails(
  userId: string,
  query: SearchEmailsQuery,
  indexName = EMAIL_INDEX_NAME,
  client: Client = getElasticsearchClient(),
) {
  await ensureEmailIndex(indexName, client);

  const filterClauses: Array<Record<string, unknown>> = [{ term: { userId } }];
  if (query.status) {
    filterClauses.push({ term: { status: query.status } });
  }
  if (query.campaignId) {
    filterClauses.push({ term: { campaignId: query.campaignId } });
  }

  const mustClauses: Array<Record<string, unknown>> = [];
  if (query.q && query.q.trim().length > 0) {
    mustClauses.push({
      multi_match: {
        query: query.q.trim(),
        fields: [
          'subject^3',
          'recipientEmail^2',
          'recipientName^2',
          'senderEmail',
          'bodyText',
          'bodyHtml',
        ],
        fuzziness: 'AUTO',
      },
    });
  }

  const from = (query.page - 1) * query.limit;
  const response = await client.search<IndexedEmailDocument>({
    index: indexName,
    from,
    size: query.limit,
    query: {
      bool: {
        filter: filterClauses,
        ...(mustClauses.length > 0 ? { must: mustClauses } : {}),
      },
    },
    sort: [{ scheduledAt: { order: 'desc' } }],
  });

  const totalObj = response.hits.total;
  const total = typeof totalObj === 'number' ? totalObj : (totalObj?.value ?? 0);
  const items = response.hits.hits
    .map((hit) => hit._source)
    .filter((doc): doc is IndexedEmailDocument => Boolean(doc));

  return {
    items,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    },
  };
}

export async function deleteScheduledEmailFromIndexSafe(
  emailId: string,
  indexName = EMAIL_INDEX_NAME,
  client: Client = getElasticsearchClient(),
): Promise<void> {
  try {
    await client.delete({
      index: indexName,
      id: emailId,
      refresh: 'wait_for',
    });
  } catch (error: unknown) {
    const statusCode = (error as { meta?: { statusCode?: number } })?.meta?.statusCode;
    if (statusCode !== 404) {
      console.error(
        `[Elasticsearch] Failed to delete email ${emailId} from index:`,
        error,
      );
    }
  }
}
