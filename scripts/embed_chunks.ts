/**
 * Offline, idempotent chunking + embedding pipeline for MBAUnlocked RAG (PR 6a).
 *
 * Defaults to --dry-run (zero DB writes, zero Gemini API calls).
 * Never logs chunk text, transcript text, or secrets — counts/tokens/cost only.
 *
 * Usage:
 *   npx tsx scripts/embed_chunks.ts                          # dry-run (default)
 *   npx tsx scripts/embed_chunks.ts --apply                  # sync + embed (cap $1.00)
 *   npx tsx scripts/embed_chunks.ts --apply --max-cost-usd 0.50 --batch-size 50
 */
import { PrismaClient } from '@prisma/client';
import { chunkTranscript, type TranscriptChunkCandidate } from '../src/lib/rag/chunker';
import {
  BATCH_EMBED_COST_PER_1M_TOKENS,
  embedBatchWithGemini,
  estimateEmbeddingCostUsd,
  estimateTokens,
  formatVectorLiteral,
  MAX_GEMINI_EMBED_BATCH_SIZE,
  resolveEmbeddingConfig,
  STANDARD_EMBED_COST_PER_1M_TOKENS,
} from '../src/lib/rag/embeddings';

const APPLY = process.argv.includes('--apply');

function readNumericArg(flag: string, fallback: number): number {
  const idx = process.argv.indexOf(flag);
  if (idx === -1 || idx + 1 >= process.argv.length) return fallback;
  const parsed = Number(process.argv[idx + 1]);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`Invalid value for ${flag}: must be a positive number.`);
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

async function main() {
  // Condition 1: strictly validate EMBEDDING_DIMENSION === 768 before doing anything
  const { model, dimension } = resolveEmbeddingConfig(process.env);
  const maxCostUsd = readNumericArg('--max-cost-usd', 1.0);
  const rawBatchSize = Math.floor(readNumericArg('--batch-size', 50));
  const batchSize = Math.min(MAX_GEMINI_EMBED_BATCH_SIZE, Math.max(1, rawBatchSize));
  const paceMs = Math.max(0, Math.floor(readNumericArg('--pace-ms', 1_200)));

  console.log(`=== PR 6a Chunk & Embed (${APPLY ? 'APPLY MODE' : 'DRY-RUN MODE'}) ===`);
  console.log(`Model: ${model} | Dimension: ${dimension} | Batch size: ${batchSize} | Max cost USD: $${maxCostUsd.toFixed(4)}`);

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
    const estCostStd = estimateEmbeddingCostUsd(estTokensToEmbed, STANDARD_EMBED_COST_PER_1M_TOKENS);
    const estCostBatch = estimateEmbeddingCostUsd(estTokensToEmbed, BATCH_EMBED_COST_PER_1M_TOKENS);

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
    console.log(
      `Estimated cost -> standard ($0.15/1M): $${estCostStd.toFixed(4)} | batch ($0.075/1M): $${estCostBatch.toFixed(4)}`
    );

    if (!APPLY) {
      console.log('Dry-run complete. Zero writes and zero API calls performed.');
      return;
    }

    if (!hasChunkTable) {
      throw new Error('TranscriptChunk table does not exist yet. Run prisma migrate deploy first.');
    }

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey && toEmbed.length > 0) {
      throw new Error('GEMINI_API_KEY must be set when running --apply with chunks needing embeddings.');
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

    // 3. Embed in batches with strict --max-cost-usd guard BEFORE each batch API call
    let embeddedCount = 0;
    let cumulativeTokens = 0;
    let cumulativeCostUsd = 0;

    for (let i = 0; i < toEmbed.length; i += batchSize) {
      const batch = toEmbed.slice(i, i + batchSize);
      const batchTokens = batch.reduce((s, c) => s + estimateTokens(c.chunkText), 0);
      const batchCostUsd = estimateEmbeddingCostUsd(batchTokens, STANDARD_EMBED_COST_PER_1M_TOKENS);

      if (cumulativeCostUsd + batchCostUsd > maxCostUsd) {
        console.error(
          `ABORTED before batch ${Math.floor(i / batchSize) + 1}: projected cost $${(
            cumulativeCostUsd + batchCostUsd
          ).toFixed(4)} exceeds --max-cost-usd $${maxCostUsd.toFixed(4)}. Progress saved (${embeddedCount}/${toEmbed.length} embedded).`
        );
        process.exitCode = 2;
        return;
      }

      const vectors = await embedBatchWithGemini({
        texts: batch.map((c) => c.chunkText),
        apiKey: apiKey!,
        model,
        dimension,
        taskType: 'RETRIEVAL_DOCUMENT',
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
        `  Embedded ${embeddedCount}/${toEmbed.length} | tokens: ${cumulativeTokens} | est cost: $${cumulativeCostUsd.toFixed(4)}`
      );

      if (i + batchSize < toEmbed.length && paceMs > 0) {
        await new Promise((r) => setTimeout(r, paceMs));
      }
    }

    const totalInDb = await prisma.$queryRawUnsafe<Array<{ total: number; embedded: number }>>(
      `SELECT count(*)::int AS total, count(*) FILTER (WHERE "embedding" IS NOT NULL)::int AS embedded FROM "TranscriptChunk"`
    );
    console.log(
      `Done. TranscriptChunk rows: ${totalInDb[0].total} | Embedded: ${totalInDb[0].embedded} | Run est cost: $${cumulativeCostUsd.toFixed(4)}`
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('embed_chunks failed:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
