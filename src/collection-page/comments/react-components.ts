export interface SourceLocation {
  fileName: string;
  lineNumber?: number;
  columnNumber?: number;
}

interface ComponentType {
  name?: string;
  displayName?: string;
  render?: ComponentType;
  type?: ComponentType;
  __docgenInfo?: { filePath?: string };
  __storyfeedbackSource?: SourceLocation;
}

interface Fiber {
  type?: ComponentType | string;
  return?: Fiber;
  child?: Fiber;
  sibling?: Fiber;
  stateNode?: Node;
  _debugSource?: SourceLocation;
  _debugStack?: { stack?: string };
  _debugOwner?: Fiber;
}

export interface ReactComponent {
  name: string;
  elements: Element[];
  source?: SourceLocation;
  usage?: SourceLocation;
}

function typeName(type: ComponentType | string | undefined): string | undefined {
  if (!type || typeof type === 'string') return undefined;
  return type.displayName || type.name || typeName(type.render ?? type.type);
}

function fiberOf(element: Element): Fiber | undefined {
  const key = Object.keys(element).find((name) => name.startsWith('__reactFiber$'));
  return key ? (element as unknown as Record<string, Fiber>)[key] : undefined;
}

/** React 19's development stack contains the JSX creation site, not a definition location. */
function usageOf(fiber: Fiber): SourceLocation | undefined {
  if (fiber._debugSource) return fiber._debugSource;
  const lines = fiber._debugStack?.stack?.split('\n') ?? [];
  for (const line of lines) {
    const match = line.match(/(https?:\/\/[^\s)]+):(\d+):(\d+)\)?$/);
    if (!match || match[1]!.includes('/node_modules/')) continue;
    const url = new URL(match[1]!);
    return {
      fileName: decodeURIComponent(url.pathname).replace(/^\/@fs\//, '/'),
      lineNumber: Number(match[2]),
      columnNumber: Number(match[3]),
    };
  }
  return undefined;
}

function rootsOf(fiber: Fiber): Element[] {
  const elements: Element[] = [];
  const visit = (node: Fiber | undefined, depth: number) => {
    if (!node || depth > 80 || elements.length >= 100) return;
    if (node.stateNode?.nodeType === 1) {
      elements.push(node.stateNode as Element);
      const rect = (node.stateNode as Element).getBoundingClientRect();
      if (rect.width && rect.height) return;
    }
    for (let child = node.child; child; child = child.sibling) visit(child, depth + 1);
  };
  visit(fiber, 0);
  return elements;
}

/** Component instances on the selected host's React ancestry, including Portal owners. */
export function reactComponents(element: Element): ReactComponent[] {
  const result: ReactComponent[] = [];
  for (let fiber = fiberOf(element), count = 0; fiber && count < 100; fiber = fiber.return, count++) {
    const name = typeName(fiber.type);
    if (!name) continue;
    const type = fiber.type as ComponentType;
    const source = type.__storyfeedbackSource ?? type.render?.__storyfeedbackSource ?? type.type?.__storyfeedbackSource;
    const fileName =
      source?.fileName ??
      type.__docgenInfo?.filePath ??
      type.render?.__docgenInfo?.filePath ??
      type.type?.__docgenInfo?.filePath;
    result.push({
      name,
      elements: rootsOf(fiber).sort(
        (a, b) => Number(!!b.getBoundingClientRect().height) - Number(!!a.getBoundingClientRect().height),
      ),
      ...(fileName ? { source: { ...source, fileName } } : {}),
      usage: usageOf(fiber),
    });
    if (result.length >= 40) break;
  }
  return result;
}

/** Comment evidence is local: the nearest source-backed owner, never the whole ancestry. */
export function commentComponent(element: Element): ReactComponent | undefined {
  return reactComponents(element).find((component) => {
    const file = component.source?.fileName;
    return file && !file.includes('node_modules') && !file.includes('.storybook/');
  });
}

/** Local component ancestry, from the outermost owner to the selected element's nearest owner. */
export function commentComponentTree(element: Element): string[] {
  return reactComponents(element)
    .filter((component) => {
      const file = component.source?.fileName;
      return file && !file.includes('node_modules') && !file.includes('.storybook/');
    })
    .reverse()
    .map((component) => component.name)
    .filter((name, index, names) => index === 0 || name !== names[index - 1]);
}

export function elementUsage(element: Element): SourceLocation | undefined {
  const fiber = fiberOf(element);
  return fiber ? usageOf(fiber) : undefined;
}

/** Local component boundaries: shared host roots are grouped, preserving instance identity. */
export function layoutComponents(doc: Document): ReactComponent[] {
  const seen = new Map<Element, Set<string>>();
  const result: ReactComponent[] = [];
  for (const element of Array.from(doc.body.querySelectorAll('*'))) {
    if (!fiberOf(element)) continue;
    for (const component of reactComponents(element)) {
      const root = component.elements[0];
      if (!root || seen.get(root)?.has(component.name) || !root.isConnected) continue;
      // Prefer application components with source metadata over library implementation wrappers.
      const file = component.source?.fileName;
      if (!file || file.includes('node_modules') || file.includes('.storybook/')) continue;
      const names = seen.get(root) ?? new Set<string>();
      names.add(component.name);
      seen.set(root, names);
      result.push(component);
      if (result.length >= 150) return result;
    }
  }
  return result;
}
