import React, { useEffect, useState } from 'react';

// Text with LaTeX between $…$ (inline) or $$…$$ (display), typeset with
// KaTeX. KaTeX and its stylesheet load on first use, so pages that never
// show maths do not carry them. Until it has loaded, and for anything
// outside the dollar signs, the text is shown as typed.

const MATH = /(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)/g;

let katexPromise = null;
function loadKatex() {
  if (!katexPromise) {
    katexPromise = Promise.all([import('katex'), import('katex/dist/katex.min.css')])
      .then(([module]) => module.default || module)
      .catch((err) => { katexPromise = null; throw err; });
  }
  return katexPromise;
}

export function hasLatex(text) {
  MATH.lastIndex = 0;
  return MATH.test(String(text || ''));
}

export default function LatexText({ text, className }) {
  const [katex, setKatex] = useState(null);
  const value = String(text ?? '');
  const wanted = hasLatex(value);

  useEffect(() => {
    if (!wanted || katex) return undefined;
    let cancelled = false;
    loadKatex().then((k) => { if (!cancelled) setKatex(() => k); }).catch(() => {});
    return () => { cancelled = true; };
  }, [wanted, katex]);

  if (!wanted || !katex) return <span className={className}>{value}</span>;

  return (
    <span className={className}>
      {value.split(MATH).map((part, index) => {
        if (index % 2 === 0) return part ? <React.Fragment key={index}>{part}</React.Fragment> : null;
        const display = part.startsWith('$$');
        const expression = display ? part.slice(2, -2) : part.slice(1, -1);
        // KaTeX escapes its input and, with `trust` off, emits no links or raw HTML.
        const html = katex.renderToString(expression, { displayMode: display, throwOnError: false, strict: 'ignore' });
        return <span key={index} dangerouslySetInnerHTML={{ __html: html }} />;
      })}
    </span>
  );
}
