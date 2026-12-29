import { REPOSITORY } from '@commend/core/app';
import { fromMarkdown } from 'mdast-util-from-markdown';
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
const sections: { title: string; blocks: { isList: boolean; items: Piece[][] }[] }[] = [];
for (const node of fromMarkdown(security).children as Any[]) {
  if (node.type === 'heading') sections.push({ title: textOf(node), blocks: [] });
  else {
    const isList = node.type === 'list';
    const items = isList ? node.children!.map(piecesOf) : [piecesOf(node)];
    sections.at(-1)!.blocks.push({ isList, items });
  }
}

export const load = () => ({ sections });
