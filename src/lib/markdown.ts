/**
 * Safe, zero-dependency Markdown parser that produces a structured AST
 * (rendered directly to React elements — never uses dangerouslySetInnerHTML).
 */

export type InlineNode =
  | { type: 'text'; value: string }
  | { type: 'strong'; children: InlineNode[] }
  | { type: 'em'; children: InlineNode[] }
  | { type: 'code'; value: string }
  | { type: 'link'; href: string; label: string }
  | { type: 'br' };

export type BlockNode =
  | { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; children: InlineNode[] }
  | { type: 'paragraph'; children: InlineNode[] }
  | { type: 'blockquote'; children: InlineNode[] }
  | { type: 'ul'; items: InlineNode[][] }
  | { type: 'ol'; items: InlineNode[][] }
  | { type: 'codeblock'; value: string }
  | { type: 'hr' };

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
};

/**
 * Decodes HTML entities (including double-escaped Reddit entities like &amp;#x200B;)
 * and strips zero-width invisible characters.
 */
export function decodeHtmlEntities(input: string): string {
  let text = input;
  // Two passes handle double-escaped Reddit strings like "&amp;#x200B;" or "&amp;amp;"
  for (let pass = 0; pass < 2; pass++) {
    const next = text
      .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
        const code = parseInt(hex, 16);
        if (code === 0x200b || code === 0x200c || code === 0x200d || code === 0xfeff) return '';
        if (code >= 0 && code <= 0x10ffff) return String.fromCodePoint(code);
        return '';
      })
      .replace(/&#(\d+);/g, (_, dec) => {
        const code = parseInt(dec, 10);
        if (code === 8203 || code === 8204 || code === 8205 || code === 65279) return '';
        if (code >= 0 && code <= 0x10ffff) return String.fromCodePoint(code);
        return '';
      })
      .replace(/&([a-zA-Z]+);/g, (full, name) => {
        const replacement = NAMED_ENTITIES[name.toLowerCase()];
        return replacement !== undefined ? replacement : full;
      });
    if (next === text) break;
    text = next;
  }

  // Strip literal zero-width characters
  return text.replace(/[\u200B-\u200D\uFEFF]/g, '');
}

/**
 * Strips dangerous HTML blocks (<script>, <style>, <iframe>, <object>, <embed>)
 * and inline HTML tags while keeping plain text comparison operators like "x < 5".
 */
export function stripUnsafeHtml(input: string): string {
  return input
    // Remove entire script/style/iframe/object/embed elements and their contents
    .replace(/<(script|style|iframe|object|embed|svg)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    // Remove self-closing/unclosed dangerous tags
    .replace(/<\/?(script|style|iframe|object|embed|svg|img|video|audio|form|input|button|link|meta)\b[^>]*>/gi, '')
    // Remove other simple HTML tags like <b>, <div>, <span style="...">, <br/>
    .replace(/<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s+[^<>]*)?\/?>/g, (tag) => {
      if (/^<br\s*\/?>$/i.test(tag)) return '\n';
      return '';
    });
}

export function isSafeLinkUrl(url: string): string | null {
  if (!url || typeof url !== 'string') return null;
  // Strip ASCII control chars (0x00-0x1F, 0x7F) and trim surrounding whitespace
  const cleaned = url.replace(/[\u0000-\u001F\u007F]+/g, '').trim();
  if (!cleaned) return null;

  // Reject protocol-relative links (e.g. "//evil.com")
  if (cleaned.startsWith('//')) return null;

  // Strip whitespace too when inspecting the scheme so "java script:" / "java\tscript:" cannot sneak past
  const schemeProbe = cleaned.replace(/\s+/g, '').toLowerCase();
  if (
    schemeProbe.startsWith('javascript:') ||
    schemeProbe.startsWith('data:') ||
    schemeProbe.startsWith('vbscript:')
  ) {
    return null;
  }

  try {
    const parsed = new URL(cleaned);
    if (
      parsed.protocol === 'http:' ||
      parsed.protocol === 'https:' ||
      parsed.protocol === 'mailto:'
    ) {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Sanitizes stray/unmatched `**` markers and masks inline profanity censoring like `A****H`
 * so raw `**` never leaks into displayed text.
 */
function normalizeAsterisks(text: string): string {
  // Replace runs of 3+ asterisks inside a word (e.g. A****H) with bullet masking
  return text.replace(/([A-Za-z0-9])\*{3,}([A-Za-z0-9])/g, (match, before, after) => {
    const starCount = match.length - 2;
    return `${before}${'•'.repeat(Math.min(starCount, 5))}${after}`;
  });
}

/**
 * Replaces bare standalone "NA" tokens in plain display contexts if needed,
 * and cleans leftover unmatched `**` markers from inline text nodes.
 */
function cleanPlainText(text: string): string {
  // Remove any leftover raw "**" markers from malformed/unclosed markdown
  return text.replace(/\*{2,}/g, '');
}

/**
 * Parses inline markdown syntax into safe InlineNode[] elements.
 */
export function parseInlineMarkdown(input: string): InlineNode[] {
  const text = normalizeAsterisks(input);
  const nodes: InlineNode[] = [];
  let i = 0;

  const pushText = (raw: string) => {
    const cleaned = cleanPlainText(raw);
    if (!cleaned) return;
    const prev = nodes[nodes.length - 1];
    if (prev && prev.type === 'text') {
      prev.value += cleaned;
    } else {
      nodes.push({ type: 'text', value: cleaned });
    }
  };

  while (i < text.length) {
    // Line break
    if (text[i] === '\n') {
      nodes.push({ type: 'br' });
      i += 1;
      continue;
    }

    // Inline code: `...`
    if (text[i] === '`') {
      const end = text.indexOf('`', i + 1);
      if (end > i + 1) {
        nodes.push({ type: 'code', value: text.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }

    // Markdown link: [label](url)
    if (text[i] === '[') {
      const closeBracket = text.indexOf(']', i + 1);
      if (closeBracket > i + 1 && text[closeBracket + 1] === '(') {
        const closeParen = text.indexOf(')', closeBracket + 2);
        if (closeParen > closeBracket + 2) {
          const label = cleanPlainText(text.slice(i + 1, closeBracket));
          const url = text.slice(closeBracket + 2, closeParen);
          const safeHref = isSafeLinkUrl(url);
          if (safeHref) {
            nodes.push({ type: 'link', href: safeHref, label: label || safeHref });
          } else {
            pushText(label);
          }
          i = closeParen + 1;
          continue;
        }
      }
    }

    // Bold + Italic: ***text***
    if (text.startsWith('***', i)) {
      const end = text.indexOf('***', i + 3);
      if (end > i + 3) {
        const inner = text.slice(i + 3, end);
        if (inner.trim()) {
          nodes.push({
            type: 'strong',
            children: [{ type: 'em', children: parseInlineMarkdown(inner) }],
          });
          i = end + 3;
          continue;
        }
      }
    }

    // Bold: **text** or __text__
    if (text.startsWith('**', i) || text.startsWith('__', i)) {
      const marker = text.slice(i, i + 2);
      const end = text.indexOf(marker, i + 2);
      if (end > i + 2) {
        const inner = text.slice(i + 2, end);
        // Only treat as bold if inner isn't just whitespace or asterisks
        if (inner.trim() && !/^\*+$/.test(inner.trim())) {
          nodes.push({
            type: 'strong',
            children: parseInlineMarkdown(inner),
          });
          i = end + 2;
          continue;
        }
      }
      // Unmatched `**`: skip marker so raw "**" never renders
      if (marker === '**') {
        i += 2;
        continue;
      }
    }

    // Italic: *text* (avoid matching standalone bullet or math like "2 * 3")
    if (text[i] === '*' && i + 1 < text.length && !/\s/.test(text[i + 1])) {
      const end = text.indexOf('*', i + 1);
      if (end > i + 1 && !/\s/.test(text[end - 1])) {
        const inner = text.slice(i + 1, end);
        if (!inner.includes('\n')) {
          nodes.push({
            type: 'em',
            children: parseInlineMarkdown(inner),
          });
          i = end + 1;
          continue;
        }
      }
    }

    pushText(text[i]);
    i += 1;
  }

  return nodes;
}

/**
 * Sanitizes and parses raw user/scraped markdown text into safe BlockNode[].
 */
export function parseSafeMarkdown(rawInput: string | null | undefined): BlockNode[] {
  if (!rawInput || typeof rawInput !== 'string') return [];

  const decoded = decodeHtmlEntities(rawInput);
  const sanitized = stripUnsafeHtml(decoded).replace(/\r\n?/g, '\n');
  const lines = sanitized.split('\n');
  const blocks: BlockNode[] = [];

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block ```
    if (trimmed.startsWith('```')) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      i += 1; // skip closing fence
      blocks.push({ type: 'codeblock', value: codeLines.join('\n') });
      continue;
    }

    // Horizontal rule --- or ***
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: 'hr' });
      i += 1;
      continue;
    }

    // Heading #..######
    const headingMatch = /^(#{1,6})\s+(.*)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length as 1 | 2 | 3 | 4 | 5 | 6;
      blocks.push({
        type: 'heading',
        level,
        children: parseInlineMarkdown(headingMatch[2].trim()),
      });
      i += 1;
      continue;
    }

    // Blockquote >
    if (/^>\s?/.test(trimmed)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push({
        type: 'blockquote',
        children: parseInlineMarkdown(quoteLines.join('\n')),
      });
      continue;
    }

    // Unordered list (-, *, +)
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: InlineNode[][] = [];
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        items.push(parseInlineMarkdown(lines[i].trim().replace(/^[-*+]\s+/, '')));
        i += 1;
      }
      blocks.push({ type: 'ul', items });
      continue;
    }

    // Ordered list (1. )
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: InlineNode[][] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(parseInlineMarkdown(lines[i].trim().replace(/^\d+\.\s+/, '')));
        i += 1;
      }
      blocks.push({ type: 'ol', items });
      continue;
    }

    // Paragraph (consecutive non-empty, non-block lines)
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i].trim();
      if (
        !cur ||
        cur.startsWith('```') ||
        /^#{1,6}\s+/.test(cur) ||
        /^>\s?/.test(cur) ||
        /^[-*+]\s+/.test(cur) ||
        /^\d+\.\s+/.test(cur) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(cur)
      ) {
        break;
      }
      paraLines.push(lines[i].trimEnd());
      i += 1;
    }
    if (paraLines.length > 0) {
      blocks.push({
        type: 'paragraph',
        children: parseInlineMarkdown(paraLines.join('\n')),
      });
    }
  }

  return blocks;
}

/**
 * Extracts clean plain text from markdown AST (useful for search indexing & tests).
 */
export function inlineNodesToText(nodes: InlineNode[]): string {
  return nodes
    .map((node) => {
      switch (node.type) {
        case 'text':
        case 'code':
          return node.value;
        case 'link':
          return node.label;
        case 'br':
          return '\n';
        case 'strong':
        case 'em':
          return inlineNodesToText(node.children);
      }
    })
    .join('');
}

export function markdownToPlainText(rawInput: string | null | undefined): string {
  return parseSafeMarkdown(rawInput)
    .map((block) => {
      switch (block.type) {
        case 'heading':
        case 'paragraph':
        case 'blockquote':
          return inlineNodesToText(block.children);
        case 'ul':
        case 'ol':
          return block.items.map(inlineNodesToText).join('\n');
        case 'codeblock':
          return block.value;
        case 'hr':
          return '';
      }
    })
    .filter(Boolean)
    .join('\n\n');
}
