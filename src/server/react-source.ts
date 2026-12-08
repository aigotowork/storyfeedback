import type { Plugin } from 'vite';
import { relative } from 'node:path';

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
    transform(code, id) {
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
      const metadata = names
        .filter((name) => /^[A-Z]/.test(name))
        .map(
          (name) =>
            `if ((typeof ${name} === "function" || (typeof ${name} === "object" && ${name} !== null)) && Object.isExtensible(${name})) Object.defineProperty(${name}, "__storyfeedbackSource", { value: ${JSON.stringify({ fileName })}, configurable: true });`,
        );
      return metadata.length ? { code: `${code}\n${metadata.join('\n')}`, map: null } : null;
    },
  };
}
