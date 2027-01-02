import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  chunkTranscript,
  computeChunkHash,
  computeStableChunkId,
} from '../src/lib/rag/chunker';

describe('RAG chunker', () => {
  it('returns empty array for empty, whitespace, or tiny transcripts', () => {
    assert.deepEqual(
      chunkTranscript({ transcriptId: 't0', collegeId: 'iima', fullText: '' }),
      []
    );
    assert.deepEqual(
      chunkTranscript({ transcriptId: 't0', collegeId: 'iima', fullText: '   \n\t  ' }),
      []
    );
    assert.deepEqual(
      chunkTranscript({ transcriptId: 't0', collegeId: 'iima', fullText: 'Too short.' }),
      []
    );
    assert.deepEqual(
      chunkTranscript({ transcriptId: 't0', collegeId: 'iima', fullText: null }),
      []
    );
  });

  it('splits Q&A speaker turns when >=4 turn markers exist and packs cleanly', () => {
    const qaText = [
      'Profile: B.Tech CS, 24 months workex, CAT 99.5',
      'P1: Tell me about yourself and your current role in backend systems.',
      'Me: I build distributed services and handle database reliability.',
      'P2: Explain inflation and how the RBI repo rate impacts GDP growth.',
      'Me: Higher repo rates raise borrowing costs and cool aggregate demand.',
      'P1: Why MBA now instead of continuing in engineering management?',
      'Me: I want structured exposure to finance, strategy, and operations.',
    ].join('\n');

    const chunks = chunkTranscript({ transcriptId: 't-qa', collegeId: 'iima', fullText: qaText });
    assert.ok(chunks.length >= 1);
    assert.equal(chunks[0].strategy, 'qa');
    assert.ok(chunks[0].topicTags.includes('economics'));
    assert.ok(chunks[0].topicTags.includes('why-mba'));
    assert.ok(chunks[0].topicTags.includes('workex'));
  });

  it('splits multi-paragraph narrative transcripts on blank lines', () => {
    const p1 = 'First narrative paragraph about academics and undergraduate projects. '.repeat(20);
    const p2 = 'Second narrative paragraph about leadership failure and teamwork lessons. '.repeat(20);
    const p3 = 'Third narrative paragraph about budget news and current affairs discussion. '.repeat(20);
    const text = `${p1}\n\n${p2}\n\n${p3}`;

    const chunks = chunkTranscript({ transcriptId: 't-para', collegeId: 'iimb', fullText: text });
    assert.ok(chunks.length >= 2);
    assert.equal(chunks[0].strategy, 'paragraph');
    for (const c of chunks) {
      assert.ok(c.chunkText.length <= 2400, `Chunk exceeded maxChars: ${c.chunkText.length}`);
    }
  });

  it('falls back to single-newline splitting for single-spaced THEOMI transcripts', () => {
    const lines = Array.from(
      { length: 30 },
      (_, i) => `Interview line ${i + 1}: discussed economics, valuation, and industry trends in detail.`
    );
    const text = lines.join('\n');

    const chunks = chunkTranscript({ transcriptId: 't-theomi', collegeId: 'iimk', fullText: text });
    assert.ok(chunks.length >= 2);
    assert.equal(chunks[0].strategy, 'line');
    for (const c of chunks) {
      assert.ok(c.chunkText.length <= 2400, `Chunk exceeded maxChars: ${c.chunkText.length}`);
    }
  });

  it('strictly caps every chunk at maxChars even with unbroken text', () => {
    const longSingleBlock = 'Unbrokenword '.repeat(500);
    const chunks = chunkTranscript(
      { transcriptId: 't-long', collegeId: 'cap', fullText: longSingleBlock },
      { targetChars: 1800, overlapChars: 300, maxChars: 2400 }
    );
    assert.ok(chunks.length >= 3);
    for (const c of chunks) {
      assert.ok(c.chunkText.length <= 2400, `Chunk length ${c.chunkText.length} > maxChars 2400`);
    }
  });

  it('drops overlap when carrying it would breach maxChars', () => {
    // Each paragraph is 1500 chars: carrying p1 (1500) + sep (2) + p2 (1500) = 3002 > maxChars (2400)
    const p1 = 'Alpha sentence one. '.repeat(75).trim();
    const p2 = 'Beta sentence two. '.repeat(75).trim();
    assert.ok(p1.length > 1200 && p1.length < 1800);
    assert.ok(p2.length > 1200 && p2.length < 1800);

    const chunks = chunkTranscript(
      { transcriptId: 't-overlap-drop', collegeId: 'fms', fullText: `${p1}\n\n${p2}` },
      { targetChars: 1800, overlapChars: 300, maxChars: 2400 }
    );
    assert.equal(chunks.length, 2);
    assert.ok(chunks[0].chunkText.length <= 2400);
    assert.ok(chunks[1].chunkText.length <= 2400);
    assert.ok(!chunks[1].chunkText.includes('Alpha sentence one.'));
  });

  it('produces stable IDs/positions and changes contentHash on edit', () => {
    const body = 'P1: Why MBA?\nMe: Growth.\nP2: Explain GDP.\nMe: Output.\nP1: Hobbies?\nMe: Chess.';
    const first = chunkTranscript({ transcriptId: 'tr-123', collegeId: 'xlri', fullText: body });
    const repeat = chunkTranscript({ transcriptId: 'tr-123', collegeId: 'xlri', fullText: body });

    assert.equal(first[0].id, computeStableChunkId('tr-123', 0));
    assert.equal(first[0].position, 0);
    assert.deepEqual(first, repeat);

    const edited = chunkTranscript({
      transcriptId: 'tr-123',
      collegeId: 'xlri',
      fullText: `${body}\nP2: Edited follow-up question.`,
    });
    assert.equal(edited[0].id, first[0].id);
    assert.notEqual(edited[0].contentHash, first[0].contentHash);
    assert.equal(edited[0].contentHash, computeChunkHash(edited[0].chunkText));
  });
});
