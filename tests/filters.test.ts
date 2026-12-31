import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  filterAndSortColleges,
  filterTranscripts,
  computeAvailableTranscriptFilters,
  type CollegeWithStats,
  type SerializedTranscript,
} from '../src/lib/college-filters';
import {
  formatNotShared,
  formatPercentile,
  formatWorkEx,
  formatPanelSize,
  formatVerdict,
  getDateLabels,
} from '../src/lib/format';

const NOW = new Date('2026-12-31T10:00:00.000Z');

describe('filterAndSortColleges', () => {
  const colleges: CollegeWithStats[] = [
    { id: 'iima', name: 'IIM Ahmedabad', city: 'Ahmedabad', transcriptCount: 26, latestSeason: 2026 },
    { id: 'bitsom', name: 'BITSoM', city: 'Mumbai', transcriptCount: 4, latestSeason: 2025 },
    { id: 'iimb', name: 'IIM Bangalore', city: 'Bengaluru', transcriptCount: 19, latestSeason: 2026 },
    { id: 'iimraipur', name: 'IIM Raipur', city: 'Raipur', transcriptCount: 30, latestSeason: 2025 },
  ];

  it('sorts by transcript count descending by default', () => {
    const res = filterAndSortColleges(colleges, '', 'count');
    assert.deepEqual(
      res.map((c) => c.id),
      ['iimraipur', 'iima', 'iimb', 'bitsom']
    );
  });

  it('sorts alphabetically A-Z', () => {
    const res = filterAndSortColleges(colleges, '', 'name');
    assert.deepEqual(
      res.map((c) => c.id),
      ['bitsom', 'iima', 'iimb', 'iimraipur']
    );
  });

  it('sorts by latest season descending with count tie-break', () => {
    const res = filterAndSortColleges(colleges, '', 'season');
    assert.deepEqual(
      res.map((c) => c.id),
      ['iima', 'iimb', 'iimraipur', 'bitsom']
    );
  });

  it('filters by college name and city case-insensitively', () => {
    assert.deepEqual(
      filterAndSortColleges(colleges, 'mumbai').map((c) => c.id),
      ['bitsom']
    );
    assert.deepEqual(
      filterAndSortColleges(colleges, 'bengaluru').map((c) => c.id),
      ['iimb']
    );
    assert.deepEqual(filterAndSortColleges(colleges, 'nonexistent'), []);
  });
});

describe('transcript filters and availability', () => {
  const sample: SerializedTranscript[] = [
    {
      id: 't1',
      collegeId: 'iima',
      category: 'General',
      gradField: 'Engineer',
      gender: 'Male',
      catPercentile: '99.7',
      workExperience: '0',
      companyName: null,
      hasMasters: false,
      panelSize: 2,
      date: '2025-02-15T00:00:00.000Z',
      createdAt: '2026-05-14T00:00:00.000Z',
      verdict: 'Converted',
      anonymous: true,
      contactInfo: null,
      fullText: 'Kafka distributed event streaming interview.',
      questions: [],
    },
    {
      id: 't2',
      collegeId: 'iima',
      category: 'OBC',
      gradField: 'NA',
      gender: 'Female',
      catPercentile: 'NA',
      workExperience: 'NA',
      companyName: null,
      hasMasters: false,
      panelSize: 0,
      date: '2026-03-01T00:00:00.000Z',
      createdAt: '2026-05-14T00:00:00.000Z',
      verdict: 'NA',
      anonymous: true,
      contactInfo: null,
      fullText: null,
      questions: [{ q: 'Explain GST slabs', a: 'Discussed FMCG tax rates.' }],
    },
  ];

  it('hides filter options with no data', () => {
    const onlyNA: SerializedTranscript[] = [sample[1]];
    const avail = computeAvailableTranscriptFilters(onlyNA, NOW);
    assert.deepEqual(avail.seasons, ['2026']);
    assert.deepEqual(avail.verdicts, []);
    assert.deepEqual(avail.gradFields, []);
    assert.deepEqual(avail.workExBuckets, []);
  });

  it('filters by keyword across fullText and Q&A', () => {
    assert.deepEqual(
      filterTranscripts(
        sample,
        { keyword: 'kafka', season: '', verdict: '', gradField: '', workEx: '' },
        NOW
      ).map((t) => t.id),
      ['t1']
    );
    assert.deepEqual(
      filterTranscripts(
        sample,
        { keyword: 'gst slabs', season: '', verdict: '', gradField: '', workEx: '' },
        NOW
      ).map((t) => t.id),
      ['t2']
    );
  });

  it('filters by season, verdict, gradField, and workEx bucket', () => {
    const res = filterTranscripts(
      sample,
      { keyword: '', season: '2025', verdict: 'Converted', gradField: 'Engineer', workEx: 'Fresher' },
      NOW
    );
    assert.deepEqual(res.map((t) => t.id), ['t1']);
  });
});

describe('format helpers', () => {
  it('replaces bare NA with Not shared and panelSize 0 with Not sure', () => {
    assert.equal(formatNotShared('NA'), 'Not shared');
    assert.equal(formatNotShared(''), 'Not shared');
    assert.equal(formatPercentile('NA'), 'Not shared');
    assert.equal(formatPercentile('99.5'), '99.5%ile');
    assert.equal(formatWorkEx('NA'), 'Not shared');
    assert.equal(formatWorkEx('0'), 'Fresher');
    assert.equal(formatWorkEx('18'), '18 months');
    assert.equal(formatPanelSize(0), 'Not sure');
    assert.equal(formatPanelSize(3), '3');
    assert.equal(formatVerdict('NA'), 'Not shared');
    assert.equal(formatVerdict('Unknown'), 'Not shared');
  });

  it('distinguishes interview season/date from submission date and rejects future dates', () => {
    const normal = getDateLabels('2025-02-15T00:00:00.000Z', '2026-05-14T00:00:00.000Z', NOW);
    assert.equal(normal.seasonYear, 2025);
    assert.equal(normal.interviewDateLabel, '15 Feb 2025');
    assert.equal(normal.submittedDateLabel, '14 May 2026');
    assert.equal(normal.hasDistinctDates, true);

    const badFuture = getDateLabels('2028-03-27T00:00:00.000Z', '2026-10-09T00:00:00.000Z', NOW);
    assert.equal(badFuture.seasonYear, null);
    assert.equal(badFuture.interviewDateLabel, null);
    assert.equal(badFuture.submittedDateLabel, '09 Oct 2026');
  });
});
