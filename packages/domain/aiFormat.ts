export type TextSpan = {
  text: string;
  bold?: boolean;
};

export type ChatBlock =
  | { type: 'heading'; text: string }
  | { type: 'paragraph'; spans: TextSpan[] }
  | { type: 'bullet'; marker: string; spans: TextSpan[] }
  | { type: 'tableCard'; title: string; pairs: { key: string; value: string }[] };

function cleanHtmlAndBreaks(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/<\/?(?:b|strong)>/gi, '**')
    .replace(/<\/?(?:p|div|li|tr|td|th|em|i|span|table|thead|tbody|ul|ol)[^>]*>/gi, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}

export function parseInlineBold(raw: string): TextSpan[] {
  const parts = raw.split(/(\*\*[^*]+\*\*)/g);
  const out: TextSpan[] = [];
  for (const part of parts) {
    if (!part) continue;
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      out.push({ text: part.slice(2, -2), bold: true });
    } else {
      out.push({ text: part.replace(/\*\*/g, '') });
    }
  }
  return out.length ? out : [{ text: raw.replace(/\*\*/g, '') }];
}

function stripBold(s: string): string {
  return s.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
}

function splitPipeRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((c) => c.trim());
}

function isTableSeparator(line: string): boolean {
  const t = line.trim();
  if (!t.includes('-')) return false;
  return /^\|?[\s:|-]+\|?$/.test(t) && t.replace(/[\s:|]/g, '').split('').every((ch) => ch === '-');
}

function isPipeRow(line: string): boolean {
  const t = line.trim();
  return t.includes('|') && (t.match(/\|/g)?.length ?? 0) >= 2;
}

export function parseChatBlocks(rawText: string): ChatBlock[] {
  const normalized = cleanHtmlAndBreaks(rawText ?? '');
  const lines = normalized.split('\n');
  const blocks: ChatBlock[] = [];

  let i = 0;
  while (i < lines.length) {
    const line = lines[i].trim();
    if (!line) {
      i += 1;
      continue;
    }

    // Markdown pipe table -> convert into sleek mobile tableCard blocks
    if (isPipeRow(line) && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = splitPipeRow(line).map(stripBold);
      i += 2;
      while (i < lines.length && isPipeRow(lines[i])) {
        const cells = splitPipeRow(lines[i]);
        const title = stripBold(cells[0] ?? '');
        const pairs: { key: string; value: string }[] = [];
        for (let c = 1; c < Math.max(headers.length, cells.length); c++) {
          const val = stripBold((cells[c] ?? '').replace(/<br\s*\/?>/gi, ' · ').replace(/\n/g, ' · '));
          if (!val || val === '-' || val === '—') continue;
          const key = headers[c] || `Údaj ${c}`;
          pairs.push({ key, value: val });
        }
        if (title || pairs.length > 0) {
          blocks.push({ type: 'tableCard', title: title || 'Přehled', pairs });
        }
        i += 1;
      }
      continue;
    }

    // Standalone separator line like |---|---| left over from partial table
    if (isTableSeparator(line)) {
      i += 1;
      continue;
    }

    // Heading (#, ##, ###) or standalone bold title line
    const headingMatch = line.match(/^#{1,4}\s+(.+)$/);
    if (headingMatch?.[1]) {
      blocks.push({ type: 'heading', text: stripBold(headingMatch[1]) });
      i += 1;
      continue;
    }
    if (/^\*\*[^*]{3,80}\*\*$/.test(line)) {
      blocks.push({ type: 'heading', text: stripBold(line) });
      i += 1;
      continue;
    }

    // Bullet / numbered list
    const bulletMatch = line.match(/^([•*-]|\d+\.)\s+(.+)$/);
    if (bulletMatch?.[2]) {
      const marker = bulletMatch[1] === '-' || bulletMatch[1] === '*' ? '•' : bulletMatch[1];
      blocks.push({ type: 'bullet', marker, spans: parseInlineBold(bulletMatch[2].trim()) });
      i += 1;
      continue;
    }

    // Expand <br> outside tables into separate lines/paragraphs
    if (/<br\s*\/?>/i.test(line)) {
      const subLines = line.split(/<br\s*\/?>/gi).map((s) => s.trim()).filter(Boolean);
      for (const sub of subLines) {
        blocks.push({ type: 'paragraph', spans: parseInlineBold(sub) });
      }
      i += 1;
      continue;
    }

    // Fallback: inline stray pipe row without header separator
    const cleanedLine = isPipeRow(line)
      ? splitPipeRow(line)
          .map(stripBold)
          .filter(Boolean)
          .join(' · ')
      : line;

    blocks.push({ type: 'paragraph', spans: parseInlineBold(cleanedLine) });
    i += 1;
  }

  return blocks;
}
