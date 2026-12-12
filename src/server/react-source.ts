import type { Plugin } from 'vite';
import { relative } from 'node:path';
import { readFile } from 'node:fs/promises';

/** Record definition files on local React component types after TS/JSX compilation. */
export function reactSourcePlugin(): Plugin {
  let root = process.cwd();
  return {
    name: 'storyfeedback:react-source',
    enforce: 'post',
    apply: 'serve',
    configResolved(config) {
      root = config.root;
    },
    async transform(code, id) {
      const file = id.split('?')[0]!;
      if (!/\.[jt]sx$/.test(file) || file.includes('/node_modules/')) return null;
      const ast = this.parse(code);
      const names: string[] = [];
      for (const statement of ast.body) {
        const declaration =
          statement.type === 'ExportNamedDeclaration' || statement.type === 'ExportDefaultDeclaration'
            ? statement.declaration
            : statement;
        if (declaration?.type === 'FunctionDeclaration' && declaration.id) names.push(declaration.id.name);
        if (declaration?.type === 'VariableDeclaration') {
          for (const variable of declaration.declarations) {
            if (variable.id.type === 'Identifier') names.push(variable.id.name);
          }
        }
      }
      const fileName = `./${relative(root, file).replace(/\\/g, '/')}`;
      // This post transform receives compiled JS. Locate declarations in the original source
      // instead: erased types and compiled JSX can shift generated lines substantially.
      const sourceMap = this.getCombinedSourcemap();
      const sourceIndex = sourceMap.sources?.findIndex(
        (source) => source === file || source.replace(/\\/g, '/').endsWith(fileName.slice(1)),
      );
      const original =
        (sourceIndex !== undefined && sourceIndex >= 0 ? sourceMap.sourcesContent?.[sourceIndex] : undefined) ??
        (await readFile(file, 'utf8'));
      const metadata = names
        .filter((name) => /^[A-Z]/.test(name))
        .flatMap((name) => {
          const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const declaration = new RegExp(
            `^[\\t ]*(?:export\\s+(?:default\\s+)?)?(?:async\\s+)?((?:function\\s*\\*?\\s+|(?:const|let|var)\\s+)${escaped}\\b)`,
            'm',
          ).exec(original);
          if (!declaration) return [];
          const offset = declaration.index + declaration[0].indexOf(declaration[1]!);
          const before = original.slice(0, offset);
          const lineNumber = before.split('\n').length;
          const columnNumber = offset - before.lastIndexOf('\n');
          return [
            `if ((typeof ${name} === "function" || (typeof ${name} === "object" && ${name} !== null)) && Object.isExtensible(${name})) Object.defineProperty(${name}, "__storyfeedbackSource", { value: ${JSON.stringify({ fileName, lineNumber, columnNumber })}, configurable: true });`,
          ];
        });
      return metadata.length ? { code: `${code}\n${metadata.join('\n')}`, map: null } : null;
    },
  };
}
