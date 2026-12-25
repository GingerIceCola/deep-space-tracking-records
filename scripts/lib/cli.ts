export interface CliArgs {
  flags: Map<string, string | true>;
  positional: string[];
}

export function parseCli(argv = process.argv.slice(2)): CliArgs {
  const flags = new Map<string, string | true>();
  const positional: string[] = [];
  for (const arg of argv) {
    if (!arg.startsWith('--')) {
      positional.push(arg);
      continue;
    }
    const eq = arg.indexOf('=');
    if (eq < 0) flags.set(arg.slice(2), true);
    else flags.set(arg.slice(2, eq), arg.slice(eq + 1));
  }
  return { flags, positional };
}

export function flagString(args: CliArgs, name: string): string | undefined {
  const v = args.flags.get(name);
  return typeof v === 'string' ? v : undefined;
}

export function flagBool(args: CliArgs, name: string): boolean {
  return args.flags.get(name) === true || args.flags.get(name) === 'true';
}

/** Resolves the reference "now": --now, DATA_NOW, or the real clock. */
export function resolveNow(args: CliArgs): number {
  const raw = flagString(args, 'now') ?? process.env.DATA_NOW;
  if (!raw) return Date.now();
  if (/^\d+$/.test(raw)) return Number(raw);
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms)) throw new Error(`无法解析 --now / DATA_NOW：${raw}`);
  return ms;
}

export function useCacheFrom(args: CliArgs): boolean {
  return flagBool(args, 'use-cache') || process.env.HORIZONS_USE_CACHE === '1';
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}
