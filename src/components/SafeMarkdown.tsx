import React from 'react';
import { parseSafeMarkdown, parseInlineMarkdown, type InlineNode, type BlockNode } from '@/lib/markdown';

function renderInline(nodes: InlineNode[], keyPrefix: string): React.ReactNode[] {
  return nodes.map((node, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (node.type) {
      case 'text':
        return <React.Fragment key={key}>{node.value}</React.Fragment>;
      case 'br':
        return <br key={key} />;
      case 'code':
        return (
          <code
            key={key}
            style={{
              background: 'var(--surface-2)',
              padding: '0.1em 0.35em',
              borderRadius: '4px',
              fontSize: '0.9em',
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
            }}
          >
            {node.value}
          </code>
        );
      case 'strong':
        return <strong key={key}>{renderInline(node.children, key)}</strong>;
      case 'em':
        return <em key={key}>{renderInline(node.children, key)}</em>;
      case 'link':
        return (
          <a
            key={key}
            href={node.href}
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: 'var(--accent-primary)', textDecoration: 'underline' }}
          >
            {node.label}
          </a>
        );
    }
  });
}

function renderBlock(block: BlockNode, idx: number): React.ReactNode {
  const key = `block-${idx}`;
  switch (block.type) {
    case 'heading': {
      const content = renderInline(block.children, key);
      const headingStyle: React.CSSProperties = {
        color: 'var(--foreground)',
        marginTop: idx === 0 ? 0 : '1.1rem',
        marginBottom: '0.45rem',
        lineHeight: 1.3,
      };
      if (block.level === 1) return <h3 key={key} style={{ ...headingStyle, fontSize: '1.25rem' }}>{content}</h3>;
      if (block.level === 2) return <h4 key={key} style={{ ...headingStyle, fontSize: '1.125rem' }}>{content}</h4>;
      return <h5 key={key} style={{ ...headingStyle, fontSize: '1rem' }}>{content}</h5>;
    }
    case 'paragraph':
      return (
        <p key={key} style={{ marginBottom: '0.85rem', lineHeight: 1.65 }}>
          {renderInline(block.children, key)}
        </p>
      );
    case 'blockquote':
      return (
        <blockquote
          key={key}
          style={{
            borderLeft: '3px solid var(--accent-primary)',
            paddingLeft: '0.9rem',
            margin: '0.75rem 0',
            color: 'var(--text-muted)',
            fontStyle: 'italic',
          }}
        >
          {renderInline(block.children, key)}
        </blockquote>
      );
    case 'ul':
      return (
        <ul key={key} style={{ paddingLeft: '1.4rem', marginBottom: '0.85rem', lineHeight: 1.6 }}>
          {block.items.map((item, itemIdx) => (
            <li key={`${key}-li-${itemIdx}`} style={{ marginBottom: '0.3rem' }}>
              {renderInline(item, `${key}-li-${itemIdx}`)}
            </li>
          ))}
        </ul>
      );
    case 'ol':
      return (
        <ol key={key} style={{ paddingLeft: '1.4rem', marginBottom: '0.85rem', lineHeight: 1.6 }}>
          {block.items.map((item, itemIdx) => (
            <li key={`${key}-li-${itemIdx}`} style={{ marginBottom: '0.3rem' }}>
              {renderInline(item, `${key}-li-${itemIdx}`)}
            </li>
          ))}
        </ol>
      );
    case 'codeblock':
      return (
        <pre
          key={key}
          style={{
            background: 'var(--surface-2)',
            padding: '0.9rem 1rem',
            borderRadius: 'var(--radius-sm)',
            overflowX: 'auto',
            marginBottom: '0.85rem',
            fontSize: '0.875rem',
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
          }}
        >
          <code>{block.value}</code>
        </pre>
      );
    case 'hr':
      return (
        <hr
          key={key}
          style={{
            border: 'none',
            borderTop: '1px solid var(--border-color)',
            margin: '1rem 0',
          }}
        />
      );
  }
}

export default function SafeMarkdown({
  content,
  inline = false,
  className,
}: {
  content: string | null | undefined;
  inline?: boolean;
  className?: string;
}) {
  if (!content) return null;

  if (inline) {
    const cleaned = content.replace(/[\u200B-\u200D\uFEFF]/g, '');
    return <span className={className}>{renderInline(parseInlineMarkdown(cleaned), 'inline')}</span>;
  }

  const blocks = parseSafeMarkdown(content);
  return <div className={className}>{blocks.map((block, idx) => renderBlock(block, idx))}</div>;
}
