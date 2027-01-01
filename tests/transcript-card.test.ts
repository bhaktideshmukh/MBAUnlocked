import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import Module from 'node:module';

const nodeModule = Module as unknown as {
  _extensions: Record<string, (m: { exports: unknown }, filename: string) => void>;
};
nodeModule._extensions['.css'] = (mod) => {
  const stylesProxy = new Proxy(
    {},
    {
      get: (_target, prop) => (typeof prop === 'string' ? prop : ''),
    }
  );
  mod.exports = { __esModule: true, default: stylesProxy };
};

describe('TranscriptCard display of missing / not-stated fields', async () => {
  const { default: TranscriptCard } = await import('../src/components/TranscriptCard');

  it('hides panelSize 0, NA category/gender/percentile/workEx, Other gradField, and Unknown verdict', () => {
    const html = renderToStaticMarkup(
      React.createElement(TranscriptCard, {
        collegeName: 'IIM Kozhikode',
        t: {
          id: 't-theomi-1',
          collegeId: 'iimk',
          category: 'NA',
          gradField: 'Other',
          gender: 'NA',
          catPercentile: 'NA',
          workExperience: 'NA',
          companyName: null,
          hasMasters: false,
          panelSize: 0,
          date: '2026-02-20T00:00:00.000Z',
          createdAt: '2027-01-01T00:00:00.000Z',
          verdict: 'Unknown',
          anonymous: true,
          contactInfo: null,
          sourceType: 'IMPORT',
          fullText: 'Sample transcript text.',
          questions: [],
        },
      })
    );

    assert.ok(!html.includes('Not shared'), 'Should hide not-stated fields instead of repeating "Not shared"');
    assert.ok(!html.includes('Percentile:'), 'Should hide missing percentile label');
    assert.ok(!html.includes('Verdict:'), 'Should hide Unknown verdict badge');
    assert.ok(!html.includes('Panel size'), 'Should hide panelSize 0');
    assert.ok(!html.includes('>NA<'), 'Should never display raw NA');
    assert.ok(!html.includes('Unknown'), 'Should never display raw Unknown');
    assert.ok(!html.includes('>Other<'), 'Should hide unparsed default gradField "Other"');
    assert.ok(!html.includes('<p>'), 'Should omit empty profile summary <p> when all profile fields are hidden');
    assert.ok(html.includes('Imported submission'));
    assert.ok(html.includes('2026 season'));
  });

  it('renders stated profile fields and verdict normally', () => {
    const html = renderToStaticMarkup(
      React.createElement(TranscriptCard, {
        collegeName: 'IIM Ahmedabad',
        t: {
          id: 't-stated-1',
          collegeId: 'iima',
          category: 'General',
          gradField: 'Engineer',
          gender: 'Female',
          catPercentile: '99.5',
          workExperience: '0',
          companyName: 'Acme Corp',
          hasMasters: false,
          panelSize: 0,
          date: '2026-02-15T00:00:00.000Z',
          createdAt: '2027-01-01T00:00:00.000Z',
          verdict: 'Converted',
          anonymous: true,
          contactInfo: null,
          sourceType: 'IMPORT',
          fullText: 'Sample transcript text.',
          questions: [],
        },
      })
    );

    assert.ok(html.includes('99.5%ile'));
    assert.ok(html.includes('General'));
    assert.ok(html.includes('Engineer'));
    assert.ok(html.includes('Female'));
    assert.ok(html.includes('Work Ex: Fresher (Acme Corp)'));
    assert.ok(html.includes('Verdict: Converted'));
    assert.ok(!html.includes('Panel size'));
  });
});
