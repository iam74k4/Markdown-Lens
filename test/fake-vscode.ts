import Module from 'node:module';

/** The part of the VS Code API that the file list uses, over files in memory. Import it before the
 * modules under test. Events are sent by the test, so their order never depends on a real watcher. */
class Uri {
  private constructor(readonly scheme: string, readonly path: string) {}
  static parse(value: string) { const [, scheme, path] = /^([a-z][\w+.-]*):\/\/(.*)$/i.exec(value)!; return new Uri(scheme, decodeURIComponent(path)); }
  get fsPath() { return this.path; }
  toString() { return `${this.scheme}://${encodeURI(this.path)}`; }
}
class EventEmitter<T> {
  private listeners = new Set<(value: T) => void>();
  readonly event = (listener: (value: T) => void) => { this.listeners.add(listener); return { dispose: () => { this.listeners.delete(listener); } }; };
  fire(value: T) { this.listeners.forEach(listener => listener(value)); }
  dispose() { this.listeners.clear(); }
}
const never = () => ({ dispose() {} });
const files = new Map<string, { text: string; mtime: number }>();
const settings: Record<string, unknown> = {};
const created = new EventEmitter<Uri>(), deleted = new EventEmitter<Uri>();
let clock = 0;
const file = (uri: Uri) => { const found = files.get(uri.toString()); if (!found) throw new Error(`File not found: ${uri}`); return found; };

/** What the test does to the workspace. Only `report…` tells the extension about it. */
export const disk = {
  settings,
  reset() { files.clear(); for (const key of Object.keys(settings)) delete settings[key]; },
  write(uri: string, text: string) { files.set(uri, { text, mtime: ++clock }); },
  /** Like rename(2): keeps the content and its time, and replaces a file that has the new name. */
  rename(from: string, to: string) { files.set(to, file(Uri.parse(from))); files.delete(from); },
  reportCreated(uri: string) { created.fire(Uri.parse(uri)); },
  reportDeleted(uri: string) { deleted.fire(Uri.parse(uri)); },
};

const vscode = {
  Uri, EventEmitter,
  workspace: {
    textDocuments: [],
    createFileSystemWatcher: () => ({ onDidChange: never, onDidCreate: created.event, onDidDelete: deleted.event, dispose() {} }),
    onDidChangeTextDocument: never, onDidChangeWorkspaceFolders: never, onDidChangeConfiguration: never,
    getConfiguration: () => ({ get: (key: string, fallback?: unknown) => settings[key] ?? fallback }),
    findFiles: async () => [...files.keys()].map(key => Uri.parse(key)),
    fs: {
      stat: async (uri: Uri) => { const { text, mtime } = file(uri); return { mtime, size: Buffer.byteLength(text) }; },
      readFile: async (uri: Uri) => Buffer.from(file(uri).text),
    },
  },
};
const loader = Module as unknown as { _load(request: string, ...rest: unknown[]): unknown };
const load = loader._load;
loader._load = function (this: unknown, request: string, ...rest: unknown[]) { return request === 'vscode' ? vscode : load.call(this, request, ...rest); };
