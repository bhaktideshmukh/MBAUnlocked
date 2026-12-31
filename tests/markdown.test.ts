import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  parseSafeMarkdown,
  markdownToPlainText,
  decodeHtmlEntities,
  stripUnsafeHtml,
  isSafeLinkUrl,
} from '../src/lib/markdown';
import SafeMarkdown from '../src/components/SafeMarkdown';

describe('decodeHtmlEntities', () => {
  it('decodes double-escaped Reddit entities and strips zero-width chars', () => {
    assert.equal(decodeHtmlEntities('Venue &amp; Date'), 'Venue & Date');
    assert.equal(decodeHtmlEntities('Line 1 &amp;#x200B; Line 2'), 'Line 1  Line 2');
    assert.equal(decodeHtmlEntities('Don&apos;t panic &mdash; breathe'), 'Don\'t panic — breathe');
  });
});

describe('stripUnsafeHtml', () => {
  it('strips script, style, iframe, img, and inline HTML tags', () => {
    const dirty = 'Hello <script>alert("xss")</script><b>world</b><img src=x onerror=alert(1)>';
    const clean = stripUnsafeHtml(dirty);
    assert.ok(!clean.includes('<script'));
    assert.ok(!clean.includes('alert('));
    assert.ok(!clean.includes('<img'));
    assert.ok(!clean.includes('<b>'));
    assert.ok(clean.includes('Hello world'));
  });

  it('preserves plain comparison operators like x < 5', () => {
    assert.equal(stripUnsafeHtml('If score < 5 and x > 2'), 'If score < 5 and x > 2');
  });
});

describe('parseSafeMarkdown', () => {
  it('renders bold text cleanly without leaving raw "**"', () => {
    const sample = '**Date: 14th Feb**\n\nAWT topic - **Net zero carbon emissions**\n\n**Personal interview';
    const ast = parseSafeMarkdown(sample);
    const plain = markdownToPlainText(sample);

    assert.ok(!plain.includes('**'), `Expected no raw ** in: ${plain}`);
    assert.ok(plain.includes('Date: 14th Feb'));
    assert.ok(plain.includes('Net zero carbon emissions'));
    assert.ok(plain.includes('Personal interview'));

    const firstPara = ast[0];
    assert.equal(firstPara.type, 'paragraph');
    if (firstPara.type === 'paragraph') {
      assert.equal(firstPara.children[0].type, 'strong');
    }
  });

  it('masks inline censoring like A****H without leaking "**"', () => {
    const plain = markdownToPlainText('All of us are done A****H , nice talking to you.');
    assert.ok(!plain.includes('**'));
    assert.ok(plain.includes('A••••H'));
  });

  it('blocks javascript: and data: links while allowing https:// links', () => {
    const sample = '[bad](javascript:alert(1)) and [ok](https://example.com/path)';
    const ast = parseSafeMarkdown(sample);
    assert.equal(ast[0].type, 'paragraph');
    if (ast[0].type === 'paragraph') {
      const links = ast[0].children.filter((n) => n.type === 'link');
      assert.equal(links.length, 1);
      if (links[0].type === 'link') {
        assert.equal(links[0].href, 'https://example.com/path');
        assert.equal(links[0].label, 'ok');
      }
    }
  });

  it('blocks mixed-case, whitespace/control-char obfuscated, and protocol-relative links', () => {
    const unsafeUrls = [
      'javascript:alert(1)',
      'JaVaScRiPt:alert(1)',
      'JAVASCRIPT:alert(1)',
      '  java\tscript:alert(1)',
      'java\nscript:alert(1)',
      '\u0000javascript:alert(1)',
      'java script:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'DaTa:text/html,hi',
      'vbscript:msgbox(1)',
      '//evil.example/path',
      '  //evil.example/path',
    ];

    for (const url of unsafeUrls) {
      assert.equal(isSafeLinkUrl(url), null, `Expected unsafe URL to be blocked: ${JSON.stringify(url)}`);
      const ast = parseSafeMarkdown(`[click](${url})`);
      assert.equal(ast[0].type, 'paragraph');
      if (ast[0].type === 'paragraph') {
        const links = ast[0].children.filter((n) => n.type === 'link');
        assert.equal(links.length, 0, `Expected no link node for: ${JSON.stringify(url)}`);
      }
    }

    assert.equal(isSafeLinkUrl('https://example.com/ok'), 'https://example.com/ok');
    assert.equal(isSafeLinkUrl('http://example.com/ok'), 'http://example.com/ok');
    assert.equal(isSafeLinkUrl('mailto:help@example.com'), 'mailto:help@example.com');
  });

  it('renders SafeMarkdown external links with rel="noopener noreferrer" and target="_blank"', () => {
    const html = renderToStaticMarkup(
      React.createElement(SafeMarkdown, {
        content: 'See [official site](https://example.com/docs) and [bad](JaVaScRiPt:alert(1)).',
      })
    );
    assert.ok(html.includes('href="https://example.com/docs"'));
    assert.ok(html.includes('rel="noopener noreferrer"'));
    assert.ok(html.includes('target="_blank"'));
    assert.ok(!html.toLowerCase().includes('javascript:'));
  });

  it('parses headings, lists, blockquotes, and fenced code blocks', () => {
    const md = [
      '## Round 1',
      '',
      '> Stay calm',
      '',
      '- Question 1',
      '- Question 2',
      '',
      '1. First',
      '2. Second',
      '',
      '```',
      'const x = 1;',
      '```',
    ].join('\n');

    const types = parseSafeMarkdown(md).map((b) => b.type);
    assert.deepEqual(types, ['heading', 'blockquote', 'ul', 'ol', 'codeblock']);
  });
});
