import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, Copy } from 'lucide-react';

interface MarkdownViewProps {
  content: string;
  variant?: 'doc' | 'compact';
  className?: string;
}

const CodeFenceBlock: React.FC<{ language?: string; code: string }> = ({ language, code }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <div className="md-code-block">
      <div className="md-code-head">
        <span>{language || 'code'}</span>
        <button type="button" className="md-copy-btn" onClick={handleCopy} aria-label="Copy code">
          {copied ? <Check size={12} /> : <Copy size={12} />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="md-code-pre">
        <code>{code}</code>
      </pre>
    </div>
  );
};

export const MarkdownView: React.FC<MarkdownViewProps> = ({
  content,
  variant = 'doc',
  className = '',
}) => {
  return (
    <div className={`md-view md-${variant} ${className}`.trim()}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noreferrer">
              {children}
            </a>
          ),
          table: ({ children }) => (
            <div className="md-table-wrap">
              <table>{children}</table>
            </div>
          ),
          pre: ({ children }) => <>{children}</>,
          code: ({ className: codeClass, children }) => {
            const match = /language-([^\s]+)/.exec(codeClass || '');
            const text = String(children).replace(/\n$/, '');
            const isBlock = Boolean(match) || text.includes('\n');
            if (!isBlock) {
              return <code className="md-inline-code">{children}</code>;
            }
            return <CodeFenceBlock language={match?.[1]} code={text} />;
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
};
