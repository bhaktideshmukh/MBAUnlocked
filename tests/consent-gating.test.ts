import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import Module from 'node:module';

// Stub CSS module imports so React components can be SSR-tested under tsx --test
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

describe('consent button & dropdown rendering', async () => {
  const { default: AiMockWorkspace } = await import('../src/components/AiMockWorkspace');
  const { default: AddExperienceForm } = await import('../src/app/add-experience/AddExperienceForm');
  const { COLLEGES } = await import('../src/lib/data');

  it('AiMockWorkspace disables submit button before consent, has no duplicate "Prefer not to say", and uses all 40 COLLEGES', () => {
    const html = renderToStaticMarkup(React.createElement(AiMockWorkspace));

    assert.match(html, /<button[^>]*type="submit"[^>]*disabled=""/);

    // Exactly 2 total: once in Category, once in Gender (zero duplicates within either select)
    const preferMatches = html.match(/>Prefer not to say<\/option>/g) ?? [];
    assert.equal(
      preferMatches.length,
      2,
      `Expected 2 "Prefer not to say" options (1 Category + 1 Gender), got ${preferMatches.length}`
    );

    // Target college dropdown option IDs must EXACTLY match canonical COLLEGES (no extras, no missing, no duplicates)
    const collegeSelectMatch = html.match(/<select[^>]*id="ai-collegeId"[^>]*>([\s\S]*?)<\/select>/);
    assert.ok(collegeSelectMatch, 'Expected <select id="ai-collegeId"> in AiMockWorkspace');
    const collegeOptionValues = Array.from(
      collegeSelectMatch[1].matchAll(/<option[^>]*value="([^"]*)"/g),
      (m) => m[1]
    ).filter(Boolean);
    assert.deepEqual(
      collegeOptionValues,
      COLLEGES.map((c) => c.id),
      'AI target-college dropdown IDs must match COLLEGES exactly'
    );
    assert.ok(!html.includes('IIM Trichy'));
    assert.ok(!html.includes('IIM Ranchi'));

    // Assert NO duplicate option values or labels inside ANY <select> in AiMockWorkspace
    for (const selectMatch of html.matchAll(/<select[^>]*id="([^"]+)"[^>]*>([\s\S]*?)<\/select>/g)) {
      const selectId = selectMatch[1];
      const options = Array.from(
        selectMatch[2].matchAll(/<option[^>]*value="([^"]*)"[^>]*>([^<]*)<\/option>/g),
        (m) => ({ value: m[1], label: m[2].trim() })
      );
      assert.equal(
        new Set(options.map((o) => o.value)).size,
        options.length,
        `Duplicate option values in #${selectId}`
      );
      assert.equal(
        new Set(options.map((o) => o.label)).size,
        options.length,
        `Duplicate option labels in #${selectId}`
      );
    }

    for (const leaked of [
      'AiPredictionCache',
      'IpRateLimit',
      'bcryptjs',
      'report:&lt;ip&gt;',
      'PENDING',
      'gemini-3.5-flash',
    ]) {
      assert.ok(!html.includes(leaked), `Found leaked internal name in AiMockWorkspace: ${leaked}`);
    }
  });

  it('AddExperienceForm disables submit button before consent', () => {
    const html = renderToStaticMarkup(React.createElement(AddExperienceForm));
    assert.match(html, /<button[^>]*type="submit"[^>]*disabled=""/);
  });
});

describe('server-side consent enforcement', async () => {
  const { POST: aiPredictPost } = await import('../src/app/api/ai-predict/route');
  const { addExperienceAction } = await import('../src/app/add-experience/actions');

  it('POST /api/ai-predict rejects requests without consent=true (400)', async () => {
    for (const consent of [undefined, false, 'true', 1, null]) {
      const req = new Request('http://localhost:3000/api/ai-predict', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ collegeId: 'iima', targetCollege: 'IIM Ahmedabad', consent }),
      });
      const res = await aiPredictPost(req);
      assert.equal(res.status, 400, `Expected 400 for consent=${JSON.stringify(consent)}`);
      const body = await res.json();
      assert.equal(body.error.code, 'VALIDATION_ERROR');
      assert.ok(typeof body.error.requestId === 'string' && body.error.requestId.length > 0);
      assert.match(body.error.message, /consent/i);
    }
  });

  it('addExperienceAction rejects submissions without consent=true', async () => {
    const res = await addExperienceAction({
      collegeId: 'iima',
      date: '2025-02-15',
      panelSize: '2',
      fullText: 'This is a valid length interview transcript for testing consent.',
      consent: false,
    });
    assert.equal(res.success, undefined);
    assert.ok(res.fieldErrors?.consent);
  });
});

describe('policy pages copy & last updated date', async () => {
  const { default: PrivacyPage } = await import('../src/app/privacy/page');
  const { default: TermsPage } = await import('../src/app/terms/page');
  const { default: ModerationPage } = await import('../src/app/moderation/page');
  const { PRIVACY_LAST_UPDATED } = await import('../src/lib/privacy');

  const pages = [
    { name: '/privacy', Component: PrivacyPage },
    { name: '/terms', Component: TermsPage },
    { name: '/moderation', Component: ModerationPage },
  ];

  for (const { name, Component } of pages) {
    it(`${name} displays Last updated date and leaks no internal identifiers`, () => {
      const html = renderToStaticMarkup(React.createElement(Component));
      assert.ok(
        html.includes(`Last updated: ${PRIVACY_LAST_UPDATED}`),
        `${name} missing "Last updated: ${PRIVACY_LAST_UPDATED}"`
      );
      for (const leaked of [
        'AiPredictionCache',
        'IpRateLimit',
        'bcryptjs',
        'report:&lt;ip&gt;',
        'PENDING',
        'reporterEmail',
        'userId',
        'gemini-3.5-flash',
      ]) {
        assert.ok(!html.includes(leaked), `Found leaked internal name "${leaked}" on ${name}`);
      }
    });
  }
});
