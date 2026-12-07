// Parser og hjelpefunksjoner for Line 6 Helix-filer (.hlx / .hls / .hlb).
// Alle filene er ren JSON, så vi parser tolerant og leter etter kjente strukturer.

export type HelixKind = "hlx" | "hls" | "hlb" | "json";

export interface LoadedPreset {
  id: string;
  fileName: string;
  json: unknown;
  dirty: boolean;
}

export interface LoadedSetlist {
  fileName: string;
  json: unknown;
  entries: string[]; // navn på presets i rekkefølge
}

export interface ParamHit {
  path: string; // f.eks. "data.tone.dsp0.block8.parameters.Volume"
  name: string; // f.eks. "Volume"
  value: number;
  min?: number;
  max?: number;
  parent: Record<string, unknown>; // objektet som eier parameteren
  key: string;
}

export function kindFromFileName(fileName: string): HelixKind {
  const ext = fileName.split(".").pop()?.toLowerCase();
  if (ext === "hlx" || ext === "hls" || ext === "hlb") return ext;
  return "json";
}

export function parseHelixJson(text: string): unknown {
  return JSON.parse(text);
}

/**
 * HX Edit 3.x pakker .hls/.hlb (og noen .hlx) som et JSON-"envelope":
 * { compression: { type: "zlib", ... }, encoded_data: "<base64>", ... }.
 * Denne funksjonen pakker ut payloaden (zlib via DecompressionStream,
 * tilgjengelig i alle moderne nettlesere) og returnerer faktisk JSON.
 * Ren JSON (f.eks. .hlx) returneres som før.
 */
export async function parseHelixFileText(text: string): Promise<unknown> {
  const outer = JSON.parse(text) as Record<string, unknown>;
  const encoded = outer?.encoded_data;
  const comp = outer?.compression as Record<string, unknown> | undefined;
  if (typeof encoded === "string" && comp?.type === "zlib") {
    const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
    const stream = new Blob([bytes])
      .stream()
      .pipeThrough(new DecompressionStream("deflate"));
    const buf = await new Response(stream).arrayBuffer();
    return JSON.parse(new TextDecoder().decode(buf));
  }
  return outer;
}

/** Hent preset-navn fra et .hlx-objekt, tolerant for skjemaendringer. */
export function getPresetName(preset: unknown): string {
  const p = preset as Record<string, unknown> | null;
  const candidates = [
    p?.data && (p.data as Record<string, unknown>)?.meta,
    p?.meta,
    p?.data && (p.data as Record<string, unknown>)?.tone,
  ];
  for (const c of candidates) {
    const name = (c as Record<string, unknown> | undefined)?.name;
    if (typeof name === "string" && name.trim()) return name;
  }
  return "Ukjent preset";
}

/** Finn alle setlist-oppføringer (rekkefølge bevart) i en .hls/.hlb-struktur. */
export function extractSetlistEntries(json: unknown): string[] {
  const names: string[] = [];
  const seen = new Set<unknown>();
  const visit = (node: unknown) => {
    if (!node || typeof node !== "object" || seen.has(node)) return;
    seen.add(node);
    if (Array.isArray(node)) {
      // En liste med preset-lignende objekter?
      const named = node.filter(
        (item) =>
          item &&
          typeof item === "object" &&
          typeof getPresetName(item) === "string" &&
          getPresetName(item) !== "Ukjent preset",
      );
      if (named.length >= 2) {
        for (const item of named) names.push(getPresetName(item));
        return;
      }
      node.forEach(visit);
      return;
    }
    for (const v of Object.values(node as Record<string, unknown>)) visit(v);
  };
  visit(json);
  return names;
}

/**
 * Finn alle numeriske parametere i et preset ved å gå rekursivt gjennom
 * tone-strukturen. En parameter gjenkjennes som et objekt med numerisk
 * "value" og (vanligvis) tekstlige "name"/"id".
 */
export function findParameters(preset: unknown): ParamHit[] {
  const hits: ParamHit[] = [];
  const seen = new Set<unknown>();
  const visit = (node: unknown, path: string) => {
    if (!node || typeof node !== "object" || seen.has(node)) return;
    seen.add(node);
    if (Array.isArray(node)) {
      node.forEach((item, i) => visit(item, `${path}[${i}]`));
      return;
    }
    const obj = node as Record<string, unknown>;
    if (typeof obj.value === "number") {
      const name =
        typeof obj.name === "string"
          ? obj.name
          : typeof obj.id === "string"
            ? obj.id
            : path.split(".").pop() ?? "parameter";
      hits.push({
        path,
        name,
        value: obj.value,
        min: typeof obj.min === "number" ? obj.min : undefined,
        max: typeof obj.max === "number" ? obj.max : undefined,
        parent: obj,
        key: "value",
      });
    }
    for (const [k, v] of Object.entries(obj)) {
      if (k !== "value") visit(v, path ? `${path}.${k}` : k);
    }
  };
  visit(preset, "");
  return hits;
}

/** Samle unike parameternavn på tvers av presets (for batch-edit). */
export function collectParameterNames(presets: LoadedPreset[]): string[] {
  const set = new Set<string>();
  for (const p of presets) {
    for (const hit of findParameters(p.json)) set.add(hit.name);
  }
  return [...set].sort((a, b) => a.localeCompare(b, "no"));
}

export interface BatchResult {
  changedPresets: number;
  changedParams: number;
}

/**
 * Batch-endring: alle parametere med gitt navn (case-insensitive) i alle
 * presets. mode "set" setter absolutt verdi, "delta" justerer relativt.
 * Verdien klemmes til [min, max] når grenser finnes.
 */
export function applyBatch(
  presets: LoadedPreset[],
  paramName: string,
  mode: "set" | "delta",
  amount: number,
): BatchResult {
  let changedPresets = 0;
  let changedParams = 0;
  const needle = paramName.toLowerCase();
  for (const p of presets) {
    let touched = false;
    for (const hit of findParameters(p.json)) {
      if (hit.name.toLowerCase() !== needle) continue;
      let next = mode === "set" ? amount : hit.value + amount;
      if (hit.min !== undefined) next = Math.max(hit.min, next);
      if (hit.max !== undefined) next = Math.min(hit.max, next);
      if (next !== hit.value) {
        hit.parent[hit.key] = next;
        touched = true;
        changedParams++;
      }
    }
    if (touched) {
      changedPresets++;
      p.dirty = true;
    }
  }
  return { changedPresets, changedParams };
}

/** Endre én enkelt parameter i ett preset. */
export function setParameterValue(hit: ParamHit, value: number): void {
  let next = value;
  if (hit.min !== undefined) next = Math.max(hit.min, next);
  if (hit.max !== undefined) next = Math.min(hit.max, next);
  hit.parent[hit.key] = next;
}

/** Serialiser et preset/setlist tilbake til .hlx/.hls-tekst. */
export function serialize(json: unknown): string {
  return JSON.stringify(json, null, 2);
}

/** Last ned en tekstfil i nettleseren. */
export function downloadText(fileName: string, text: string): void {
  const blob = new Blob([text], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}
