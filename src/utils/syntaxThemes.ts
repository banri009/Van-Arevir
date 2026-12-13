import { PrismTheme } from 'prism-react-renderer';
import { SyntaxThemeId } from '../types/chat';

export const SYNTAX_THEMES: Record<
  SyntaxThemeId,
  { name: string; bg: string; border: string; theme: PrismTheme }
> = {
  oneDark: {
    name: 'One Dark Pro',
    bg: '#161B22',
    border: 'rgba(255,255,255,0.08)',
    theme: {
      plain: { color: '#ABB2BF', backgroundColor: '#161B22' },
      styles: [
        { types: ['comment', 'prolog', 'doctype', 'cdata'], style: { color: '#5C6370', fontStyle: 'italic' } },
        { types: ['punctuation'], style: { color: '#ABB2BF' } },
        { types: ['property', 'tag', 'boolean', 'number', 'constant', 'symbol', 'deleted'], style: { color: '#D19A66' } },
        { types: ['selector', 'attr-name', 'string', 'char', 'builtin', 'inserted'], style: { color: '#98C379' } },
        { types: ['operator', 'entity', 'url'], style: { color: '#56B6C2' } },
        { types: ['atrule', 'attr-value', 'keyword'], style: { color: '#C678DD' } },
        { types: ['function', 'class-name'], style: { color: '#61AFEF' } },
        { types: ['regex', 'important', 'variable'], style: { color: '#E06C75' } },
      ],
    },
  },
  tokyoNight: {
    name: 'Tokyo Night',
    bg: '#131622',
    border: 'rgba(122,162,247,0.16)',
    theme: {
      plain: { color: '#A9B1D6', backgroundColor: '#131622' },
      styles: [
        { types: ['comment', 'prolog', 'doctype', 'cdata'], style: { color: '#565F89', fontStyle: 'italic' } },
        { types: ['punctuation'], style: { color: '#9ABDF5' } },
        { types: ['property', 'tag', 'constant', 'symbol'], style: { color: '#7DCFFF' } },
        { types: ['boolean', 'number'], style: { color: '#FF9E64' } },
        { types: ['selector', 'attr-name', 'string', 'char', 'builtin', 'inserted'], style: { color: '#9ECE6A' } },
        { types: ['operator', 'entity', 'url'], style: { color: '#89DDFF' } },
        { types: ['atrule', 'attr-value', 'keyword'], style: { color: '#BB9AF7' } },
        { types: ['function', 'class-name'], style: { color: '#7AA2F7' } },
        { types: ['regex', 'important', 'variable', 'deleted'], style: { color: '#F7768E' } },
      ],
    },
  },
  dracula: {
    name: 'Dracula',
    bg: '#191A24',
    border: 'rgba(189,147,249,0.16)',
    theme: {
      plain: { color: '#F8F8F2', backgroundColor: '#191A24' },
      styles: [
        { types: ['comment', 'prolog', 'doctype', 'cdata'], style: { color: '#6272A4', fontStyle: 'italic' } },
        { types: ['punctuation'], style: { color: '#F8F8F2' } },
        { types: ['property', 'tag', 'constant', 'symbol'], style: { color: '#FF79C6' } },
        { types: ['boolean', 'number'], style: { color: '#BD93F9' } },
        { types: ['selector', 'attr-name', 'string', 'char', 'builtin', 'inserted'], style: { color: '#F1FA8C' } },
        { types: ['operator', 'entity', 'url'], style: { color: '#FF79C6' } },
        { types: ['atrule', 'attr-value', 'keyword'], style: { color: '#8BE9FD' } },
        { types: ['function', 'class-name'], style: { color: '#50FA7B' } },
        { types: ['regex', 'important', 'variable', 'deleted'], style: { color: '#FF5555' } },
      ],
    },
  },
  githubDark: {
    name: 'GitHub Dark',
    bg: '#0D1117',
    border: 'rgba(240,246,252,0.1)',
    theme: {
      plain: { color: '#E6EDF3', backgroundColor: '#0D1117' },
      styles: [
        { types: ['comment', 'prolog', 'doctype', 'cdata'], style: { color: '#8B949E', fontStyle: 'italic' } },
        { types: ['punctuation'], style: { color: '#E6EDF3' } },
        { types: ['property', 'tag', 'boolean', 'number', 'constant', 'symbol'], style: { color: '#79C0FF' } },
        { types: ['selector', 'attr-name', 'string', 'char', 'builtin', 'inserted'], style: { color: '#A5D6FF' } },
        { types: ['operator', 'entity', 'url'], style: { color: '#FF7B72' } },
        { types: ['atrule', 'attr-value', 'keyword'], style: { color: '#FF7B72' } },
        { types: ['function', 'class-name'], style: { color: '#D2A8FF' } },
        { types: ['regex', 'important', 'variable', 'deleted'], style: { color: '#FFA657' } },
      ],
    },
  },
  monokai: {
    name: 'Monokai Night',
    bg: '#181816',
    border: 'rgba(255,255,255,0.09)',
    theme: {
      plain: { color: '#F8F8F2', backgroundColor: '#181816' },
      styles: [
        { types: ['comment', 'prolog', 'doctype', 'cdata'], style: { color: '#75715E', fontStyle: 'italic' } },
        { types: ['punctuation'], style: { color: '#F8F8F2' } },
        { types: ['property', 'tag', 'constant', 'symbol'], style: { color: '#F92672' } },
        { types: ['boolean', 'number'], style: { color: '#AE81FF' } },
        { types: ['selector', 'attr-name', 'string', 'char', 'builtin', 'inserted'], style: { color: '#E6DB74' } },
        { types: ['operator', 'entity', 'url'], style: { color: '#F92672' } },
        { types: ['atrule', 'attr-value', 'keyword'], style: { color: '#66D9EF' } },
        { types: ['function', 'class-name'], style: { color: '#A6E22E' } },
        { types: ['regex', 'important', 'variable', 'deleted'], style: { color: '#FD971F' } },
      ],
    },
  },
};
