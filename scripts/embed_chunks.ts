/**
 * Offline, idempotent chunking + embedding pipeline for MBAUnlocked RAG (PR 6a).
 *
 * Default provider: Voyage AI (voyage-4-large, 1024 dims, 200M free tokens).
 * Also supports EMBEDDING_PROVIDER=gemini behind the same abstraction.
 * Defaults to --dry-run (zero DB writes, zero API calls).
 * Never logs chunk text, transcript text, or secrets — counts/tokens/cost only.
 *
 * Usage:
 *   npx tsx scripts/embed_chunks.ts                          # dry-run (default)
 *   npx tsx scripts/embed_chunks.ts --apply                  # sync + embed (cap $1.00)
 *   npx tsx scripts/embed_chunks.ts --apply --max-cost-usd 0.50 --batch-size 100
 */
import { PrismaClient } from '@prisma/client';
import { chunkTranscript, type TranscriptChunkCandidate } from '../src/lib/rag/chunker';
import {
  BATCH_EMBED_COST_PER_1M_TOKENS,
  embedBatch,
  estimateEmbeddingCostUsd,
  estimateTokens,
  formatVectorLiteral,
  getProviderMaxBatchSize,
  getProviderStandardCostPer1M,
  MAX_VOYAGE_BATCH_TOKENS,
  resolveEmbeddingConfig,
} from '../src/lib/rag/embeddings';

const APPLY = process.argv.includes('--apply');

function readNumericArg(flag: string, fallback: number): number {
  const idx = process.argv.indexOf(flag);
  if (idx === -1 || idx + 1 >= process.argv.length) return fallback;
  const parsed = Number(process.argv[idx + 1]);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error(`Invalid value for ${flag}: must be a non-negative number.`);
  }
  return parsed;
}

interface ExistingChunkMeta {
  id: string;
  transcriptId: string;
  position: number;
  contentHash: string;
  embeddingModel: string | null;
  hasEmbedding: boolean;
}

async function tableExists(prisma: PrismaClient, tableName: string): Promise<boolean> {
  const rows = await prisma.$queryRawUnsafe<Array<{ exists: boolean }>>(
    `SELECT EXISTS (
       SELECT 1 FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name = $1
     ) AS exists`,
    tableName
  );
  return Boolean(rows[0]?.exists);
}

function buildTokenBoundedBatches<T extends { chunkText: string }>(
  items: T[],
  maxItems: number,
  maxTokens: number | null
): T[][] {
  const batches: T[][] = [];
  let cur: T[] = [];
  let curTokens = 0;

  for (const item of items) {
    const t = estimateTokens(item.chunkText);
    const exceedsCount = cur.length >= maxItems;
    const exceedsTokens = maxTokens !== null && cur.length > 0 && curTokens + t > maxTokens;
    if (exceedsCount || exceedsTokens) {
      batches.push(cur);
      cur = [];
      curTokens = 0;
    }
    cur.push(item);
    curTokens += t;
  }
  if (cur.length > 0) batches.push(cur);
  return batches;
}

async function main() {
  // Strictly validate EMBEDDING_PROVIDER and EMBEDDING_DIMENSION === 1024 before doing anything
  const { provider, model, dimension } = resolveEmbeddingConfig(process.env);
  const maxBatchLimit = getProviderMaxBatchSize(provider);
  const defaultBatchSize = provider === 'voyage' ? 100 : 50;
  const defaultPaceMs = provider === 'voyage' ? 250 : 1_200;

  const maxCostUsd = readNumericArg('--max-cost-usd', 1.0);
  const rawBatchSize = Math.floor(readNumericArg('--batch-size', defaultBatchSize));
  const batchSize = Math.min(maxBatchLimit, Math.max(1, rawBatchSize));
  const paceMs = Math.floor(readNumericArg('--pace-ms', defaultPaceMs));
  const costRatePer1M = getProviderStandardCostPer1M(provider);

  console.log(`=== PR 6a Chunk & Embed (${APPLY ? 'APPLY MODE' : 'DRY-RUN MODE'}) ===`);
  console.log(
    `Provider: ${provider} | Model: ${model} | Dimension: ${dimension} | Batch size: ${batchSize} | Max cost USD: $${maxCostUsd.toFixed(4)}`
  );

  const prisma = new PrismaClient();
  try {
    const approvedTranscripts = await prisma.transcript.findMany({
      where: { moderationStatus: 'APPROVED' },
      select: { id: true, collegeId: true, fullText: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });

    const hasChunkTable = await tableExists(prisma, 'TranscriptChunk');
    const existingRows: ExistingChunkMeta[] = hasChunkTable
      ? await prisma.$queryRawUnsafe<ExistingChunkMeta[]>(`
          SELECT
            "id",
            "transcriptId",
            "position",
            "contentHash",
            "embeddingModel",
            ("embedding" IS NOT NULL) AS "hasEmbedding"
          FROM "TranscriptChunk"
        `)
      : [];

    const approvedIdSet = new Set(approvedTranscripts.map((t) => t.id));
    const existingById = new Map(existingRows.map((r) => [r.id, r]));
    const nonApprovedChunkIds = existingRows
      .filter((r) => !approvedIdSet.has(r.transcriptId))
      .map((r) => r.id);

    const candidates: TranscriptChunkCandidate[] = [];
    const seenCandidateIds = new Set<string>();
    const strategyCounts = { qa: 0, paragraph: 0, line: 0, single: 0 };

    for (const t of approvedTranscripts) {
      const chunks = chunkTranscript({
        transcriptId: t.id,
        collegeId: t.collegeId,
        fullText: t.fullText,
      });
      if (chunks.length > 0) {
        strategyCounts[chunks[0].strategy] += 1;
      }
      for (const c of chunks) {
        candidates.push(c);
        seenCandidateIds.add(c.id);
      }
    }

    const extraPositionChunkIds = existingRows
      .filter((r) => approvedIdSet.has(r.transcriptId) && !seenCandidateIds.has(r.id))
      .map((r) => r.id);

    const toUpsert: TranscriptChunkCandidate[] = [];
    const toEmbed: TranscriptChunkCandidate[] = [];
    let unchangedSkipped = 0;

    for (const c of candidates) {
      const prev = existingById.get(c.id);
      const textUnchanged = prev && prev.contentHash === c.contentHash;
      const embeddingCurrent = Boolean(prev && prev.hasEmbedding && prev.embeddingModel === model);

      if (!prev || !textUnchanged) {
        toUpsert.push(c);
        toEmbed.push(c);
      } else if (!embeddingCurrent) {
        toEmbed.push(c);
      } else {
        unchangedSkipped += 1;
      }
    }

    const estTokensAll = candidates.reduce((s, c) => s + estimateTokens(c.chunkText), 0);
    const estTokensToEmbed = toEmbed.reduce((s, c) => s + estimateTokens(c.chunkText), 0);
    const estCostStd = estimateEmbeddingCostUsd(estTokensToEmbed, costRatePer1M);

    console.log(`TranscriptChunk table exists: ${hasChunkTable}`);
    console.log(`APPROVED transcripts scanned: ${approvedTranscripts.length}`);
    console.log(
      `Chunking strategy breakdown (docs): qa=${strategyCounts.qa}, paragraph=${strategyCounts.paragraph}, line=${strategyCounts.line}, single=${strategyCounts.single}`
    );
    console.log(`Total candidate chunks: ${candidates.length} (est tokens ÷4: ${estTokensAll})`);
    console.log(`Stale non-APPROVED chunks to delete: ${nonApprovedChunkIds.length}`);
    console.log(`Extra shortened-transcript chunks to delete: ${extraPositionChunkIds.length}`);
    console.log(`Chunks to insert/update text: ${toUpsert.length}`);
    console.log(`Chunks unchanged & already embedded: ${unchangedSkipped}`);
    console.log(`Chunks needing embedding: ${toEmbed.length}`);
    console.log(`Estimated tokens to embed (÷4): ${estTokensToEmbed}`);
    if (provider === 'voyage') {
      console.log(
        `Estimated list cost -> Voyage ($${costRatePer1M.toFixed(2)}/1M): $${estCostStd.toFixed(4)} (200M free tokens on Voyage AI — expected actual cost: $0.00)`
      );
    } else {
      const estCostBatch = estimateEmbeddingCostUsd(estTokensToEmbed, BATCH_EMBED_COST_PER_1M_TOKENS);
      console.log(
        `Estimated cost -> Gemini standard ($${costRatePer1M.toFixed(2)}/1M): $${estCostStd.toFixed(4)} | batch ($0.075/1M): $${estCostBatch.toFixed(4)}`
      );
    }

    if (!APPLY) {
      console.log('Dry-run complete. Zero writes and zero API calls performed.');
      return;
    }

    if (!hasChunkTable) {
      throw new Error('TranscriptChunk table does not exist yet. Run prisma migrate deploy first.');
    }

    const apiKeyEnv = provider === 'voyage' ? 'VOYAGE_API_KEY' : 'GEMINI_API_KEY';
    const apiKey = process.env[apiKeyEnv]?.trim();
    if (!apiKey && toEmbed.length > 0) {
      throw new Error(`${apiKeyEnv} must be set when running --apply with EMBEDDING_PROVIDER=${provider}.`);
    }

    // 1. Delete stale chunks (non-APPROVED parents or extra positions)
    const idsToDelete = [...nonApprovedChunkIds, ...extraPositionChunkIds];
    if (idsToDelete.length > 0) {
      await prisma.$executeRawUnsafe(
        `DELETE FROM "TranscriptChunk" WHERE "id" = ANY($1::text[])`,
        idsToDelete
      );
      console.log(`Deleted ${idsToDelete.length} stale/removed chunks.`);
    }

    // 2. Upsert new/changed chunk text (clearing embedding so it is re-embedded)
    for (let i = 0; i < toUpsert.length; i += 50) {
      const slice = toUpsert.slice(i, i + 50);
      const values: unknown[] = [];
      const sqlTuples = slice.map((c, idx) => {
        const b = idx * 7;
        values.push(c.id, c.transcriptId, c.collegeId, c.position, c.topicTags, c.chunkText, c.contentHash);
        return `($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}::text[], $${b + 6}, $${b + 7}, NULL, NULL, CURRENT_TIMESTAMP)`;
      });
      await prisma.$executeRawUnsafe(
        `INSERT INTO "TranscriptChunk"
           ("id", "transcriptId", "collegeId", "position", "topicTags", "chunkText", "contentHash", "embedding", "embeddingModel", "updatedAt")
         VALUES ${sqlTuples.join(',\n')}
         ON CONFLICT ("id") DO UPDATE SET
           "collegeId" = EXCLUDED."collegeId",
           "position" = EXCLUDED."position",
           "topicTags" = EXCLUDED."topicTags",
           "chunkText" = EXCLUDED."chunkText",
           "contentHash" = EXCLUDED."contentHash",
           "embedding" = NULL,
           "embeddingModel" = NULL,
           "updatedAt" = CURRENT_TIMESTAMP`,
        ...values
      );
    }
    if (toUpsert.length > 0) {
      console.log(`Synced ${toUpsert.length} new/updated chunks.`);
    }

    // 3. Embed in token-bounded batches with strict --max-cost-usd guard BEFORE each batch API call
    const batches = buildTokenBoundedBatches(
      toEmbed,
      batchSize,
      provider === 'voyage' ? MAX_VOYAGE_BATCH_TOKENS : null
    );
    let embeddedCount = 0;
    let cumulativeTokens = 0;
    let cumulativeCostUsd = 0;

    for (let bIdx = 0; bIdx < batches.length; bIdx += 1) {
      const batch = batches[bIdx];
      const batchTokens = batch.reduce((s, c) => s + estimateTokens(c.chunkText), 0);
      const batchCostUsd = estimateEmbeddingCostUsd(batchTokens, costRatePer1M);

      if (cumulativeCostUsd + batchCostUsd > maxCostUsd) {
        console.error(
          `ABORTED before batch ${bIdx + 1}/${batches.length}: projected list cost $${(
            cumulativeCostUsd + batchCostUsd
          ).toFixed(4)} exceeds --max-cost-usd $${maxCostUsd.toFixed(4)}. Progress saved (${embeddedCount}/${toEmbed.length} embedded).`
        );
        process.exitCode = 2;
        return;
      }

      const vectors = await embedBatch({
        provider,
        texts: batch.map((c) => c.chunkText),
        apiKey: apiKey!,
        model,
        dimension,
        kind: 'document',
      });

      const updateValues: unknown[] = [];
      const valueTuples = batch.map((c, j) => {
        const b = j * 3;
        updateValues.push(c.id, formatVectorLiteral(vectors[j], dimension), model);
        return `($${b + 1}, $${b + 2}::vector, $${b + 3})`;
      });
      await prisma.$executeRawUnsafe(
        `UPDATE "TranscriptChunk" AS c
         SET "embedding" = v.vec,
             "embeddingModel" = v.model,
             "updatedAt" = CURRENT_TIMESTAMP
         FROM (VALUES ${valueTuples.join(',\n')}) AS v(id, vec, model)
         WHERE c."id" = v.id`,
        ...updateValues
      );

      embeddedCount += batch.length;
      cumulativeTokens += batchTokens;
      cumulativeCostUsd += batchCostUsd;
      console.log(
        `  Embedded ${embeddedCount}/${toEmbed.length} (batch ${bIdx + 1}/${batches.length}) | tokens: ${cumulativeTokens} | est list cost: $${cumulativeCostUsd.toFixed(4)}`
      );

      if (bIdx + 1 < batches.length && paceMs > 0) {
        await new Promise((r) => setTimeout(r, paceMs));
      }
    }

    const totalInDb = await prisma.$queryRawUnsafe<Array<{ total: number; embedded: number }>>(
      `SELECT count(*)::int AS total, count(*) FILTER (WHERE "embedding" IS NOT NULL)::int AS embedded FROM "TranscriptChunk"`
    );
    console.log(
      `Done. TranscriptChunk rows: ${totalInDb[0].total} | Embedded: ${totalInDb[0].embedded} | Run est list cost: $${cumulativeCostUsd.toFixed(4)}`
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('embed_chunks failed:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
