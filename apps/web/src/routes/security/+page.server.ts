import { REPOSITORY } from '@commend/core/app';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmTableFromMarkdown } from 'mdast-util-gfm-table';
import { gfmTable } from 'micromark-extension-gfm-table';
import security from '../../../../../docs/SECURITY.md?raw';

interface Piece {
  text: string;
  kind: 'text' | 'strong' | 'code' | 'link';
  href?: string;
}
type Node = ReturnType<typeof fromMarkdown>['children'][number] | { type: string };
type Any = Node & { children?: Any[]; value?: string; url?: string; depth?: number };

const textOf = ({ value, children = [] }: Any): string => value ?? children.map(textOf).join('');
/** The words of one paragraph or list item. */
function piecesOf(node: Any): Piece[] {
  if (node.type === 'strong') return [{ kind: 'strong', text: textOf(node) }];
  if (node.type === 'inlineCode') return [{ kind: 'code', text: textOf(node) }];
  if (node.type === 'link') {
    // Links in the file are relative to docs/ in the repository.
    const { href } = new URL(node.url!, `https://github.com/${REPOSITORY}/blob/main/docs/`);
    return [{ kind: 'link', text: textOf(node), href }];
  }
  return node.children ? node.children.flatMap(piecesOf) : [{ kind: 'text', text: textOf(node) }];
}

/** The same file as in the repository, so the two can't differ. One section for each heading. */
type Block = { kind: 'text' | 'list'; items: Piece[][] } | { kind: 'table'; rows: Piece[][][] };
const sections: { title: string; id: string; blocks: Block[] }[] = [];
const { children } = fromMarkdown(security, {
  extensions: [gfmTable()],
  mdastExtensions: [gfmTableFromMarkdown()],
});
for (const node of children as Any[]) {
  if (node.type === 'heading') {
    const title = textOf(node);
    sections.push({ title, id: title.toLowerCase().replaceAll(' ', '-'), blocks: [] });
  } else if (node.type === 'table') {
    const rows = node.children!.map((row) => row.children!.map(piecesOf));
    sections.at(-1)!.blocks.push({ kind: 'table', rows });
  } else {
    const kind = node.type === 'list' ? 'list' : 'text';
    const items = kind === 'list' ? node.children!.map(piecesOf) : [piecesOf(node)];
    sections.at(-1)!.blocks.push({ kind, items });
  }
}

export const load = () => ({ sections });
