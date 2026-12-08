"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import {
  applyBatch,
  collectParameterNames,
  downloadText,
  extractSetlistPresets,
  findParameters,
  getPresetName,
  kindFromFileName,
  parseHelixFileText,
  serialize,
  setParameterValue,
  type BatchResult,
  type LoadedPreset,
  type LoadedSetlist,
} from "@/lib/helix";

let idCounter = 0;
const nextId = () => `p${++idCounter}`;

export default function HelixEditorApp() {
  const [presets, setPresets] = useState<LoadedPreset[]>([]);
  const [setlist, setSetlist] = useState<LoadedSetlist | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [batchResult, setBatchResult] = useState<BatchResult | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Batch-edit state
  const paramNames = useMemo(() => collectParameterNames(presets), [presets]);
  const [batchParam, setBatchParam] = useState("Volume");
  const [batchMode, setBatchMode] = useState<"delta" | "set">("delta");
  const [batchAmount, setBatchAmount] = useState(-0.05);

  const loadFiles = useCallback(async (files: FileList | File[]) => {
    setError(null);
    const newPresets: LoadedPreset[] = [];
    let newSetlist: LoadedSetlist | null = null;
    for (const file of Array.from(files)) {
      const kind = kindFromFileName(file.name);
      if (kind !== "hlx" && kind !== "hls" && kind !== "hlb" && kind !== "json")
        continue;
      try {
        const text = await file.text();
        const json = await parseHelixFileText(text);
        if (kind === "hls" || kind === "hlb") {
          // .hls inneholder faktiske preset-objekter — gjør dem valgbare
          const embedded = extractSetlistPresets(json);
          const ids = embedded.map((presetJson) => {
            const id = nextId();
            newPresets.push({
              id,
              fileName: `${file.name} :: ${getPresetName(presetJson)}`,
              json: presetJson,
              dirty: false,
            });
            return id;
          });
          newSetlist = {
            fileName: file.name,
            json,
            entries: embedded.map((presetJson, i) => ({
              name: getPresetName(presetJson),
              presetId: ids[i],
            })),
          };
        }
        if (kind === "hlx" || kind === "json") {
          newPresets.push({
            id: nextId(),
            fileName: file.name,
            json,
            dirty: false,
          });
        }
      } catch {
        setError(`Kunne ikke parse "${file.name}" — er det gyldig JSON?`);
      }
    }
    if (newPresets.length) {
      setPresets((prev) => [...prev, ...newPresets]);
      setSelectedId((sel) => sel ?? newPresets[0].id);
    }
    if (newSetlist) setSetlist(newSetlist);
  }, []);

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDragOver(false);
      if (e.dataTransfer.files.length) void loadFiles(e.dataTransfer.files);
    },
    [loadFiles],
  );

  const runBatch = () => {
    if (!presets.length) return;
    const res = applyBatch(presets, batchParam, batchMode, batchAmount);
    setBatchResult(res);
    setPresets([...presets]); // tving re-render
  };

  const exportPreset = (p: LoadedPreset) => {
    const name = getPresetName(p.json).replace(/[^\w\- ]+/g, "").trim();
    downloadText(`${name || p.fileName}.hlx`, serialize(p.json));
  };

  const exportAll = () => {
    for (const p of presets) exportPreset(p);
    if (setlist) downloadText(setlist.fileName, serialize(setlist.json));
  };

  const selected = presets.find((p) => p.id === selectedId) ?? null;
  const selectedParams = useMemo(
    () => (selected ? findParameters(selected.json) : []),
    [selected, presets],
  );

  return (
    <div className="flex w-full max-w-5xl flex-col gap-6">
      {/* Opplasting */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
        onClick={() => inputRef.current?.click()}
        className={`cursor-pointer rounded-xl border-2 border-dashed p-8 text-center transition-colors ${
          dragOver
            ? "border-blue-500 bg-blue-50 dark:bg-blue-950"
            : "border-zinc-300 bg-white hover:border-zinc-400 dark:border-zinc-700 dark:bg-zinc-900"
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".hlx,.hls,.hlb,.json"
          className="hidden"
          onChange={(e) => {
            if (e.target.files) void loadFiles(e.target.files);
            e.target.value = "";
          }}
        />
        <p className="font-medium">Dra .hls / .hlx / .hlb-filer hit, eller klikk for å velge</p>
        <p className="mt-1 text-sm text-zinc-500">
          Filene behandles kun lokalt i nettleseren — ingenting lastes opp.
        </p>
        {error && <p className="mt-2 text-sm text-red-500">{error}</p>}
      </div>

      {(presets.length > 0 || setlist) && (
        <div className="grid gap-6 md:grid-cols-[1fr_1.4fr]">
          {/* Venstre: setlist + presetliste + batch */}
          <div className="flex flex-col gap-4">
            {setlist && (
              <section className="rounded-xl bg-white p-4 dark:bg-zinc-900">
                <h2 className="font-semibold">
                  Setlist: {setlist.fileName}
                </h2>
                <ol className="mt-2 max-h-48 list-decimal space-y-1 overflow-auto pl-5 text-sm">
                  {setlist.entries.map((entry) => (
                    <li key={entry.presetId}>
                      <button
                        onClick={() => setSelectedId(entry.presetId)}
                        className={`block w-full truncate rounded px-1 text-left hover:bg-zinc-100 dark:hover:bg-zinc-800 ${
                          entry.presetId === selectedId
                            ? "bg-blue-100 dark:bg-blue-900"
                            : ""
                        }`}
                        title={entry.name}
                      >
                        {entry.name}
                      </button>
                    </li>
                  ))}
                  {setlist.entries.length === 0 && (
                    <li className="list-none text-zinc-500">
                      Fant ingen preset-oppføringer i setlisten.
                    </li>
                  )}
                </ol>
              </section>
            )}

            <section className="rounded-xl bg-white p-4 dark:bg-zinc-900">
              <h2 className="font-semibold">
                Presets ({presets.length})
              </h2>
              <ul className="mt-2 max-h-64 space-y-1 overflow-auto text-sm">
                {presets.map((p) => (
                  <li key={p.id}>
                    <button
                      onClick={() => setSelectedId(p.id)}
                      className={`w-full rounded-lg px-3 py-2 text-left transition-colors ${
                        p.id === selectedId
                          ? "bg-blue-100 dark:bg-blue-900"
                          : "hover:bg-zinc-100 dark:hover:bg-zinc-800"
                      }`}
                    >
                      <span className="truncate">{getPresetName(p.json)}</span>
                      {p.dirty && (
                        <span className="ml-2 text-xs text-amber-500">
                          endret
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            </section>

            <section className="rounded-xl bg-white p-4 dark:bg-zinc-900">
              <h2 className="font-semibold">Batch-redigering</h2>
              <div className="mt-3 flex flex-col gap-2 text-sm">
                <label className="flex flex-col gap-1">
                  Parameter
                  <select
                    value={batchParam}
                    onChange={(e) => setBatchParam(e.target.value)}
                    className="rounded-lg border border-zinc-300 bg-transparent px-2 py-1.5 dark:border-zinc-700"
                  >
                    {paramNames.map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="flex gap-2">
                  <label className="flex flex-1 flex-col gap-1">
                    Modus
                    <select
                      value={batchMode}
                      onChange={(e) =>
                        setBatchMode(e.target.value as "delta" | "set")
                      }
                      className="rounded-lg border border-zinc-300 bg-transparent px-2 py-1.5 dark:border-zinc-700"
                    >
                      <option value="delta">Juster +/-</option>
                      <option value="set">Sett verdi</option>
                    </select>
                  </label>
                  <label className="flex flex-1 flex-col gap-1">
                    Verdi (0–1)
                    <input
                      type="number"
                      step="0.01"
                      value={batchAmount}
                      onChange={(e) => setBatchAmount(Number(e.target.value))}
                      className="rounded-lg border border-zinc-300 bg-transparent px-2 py-1.5 dark:border-zinc-700"
                    />
                  </label>
                </div>
                <button
                  onClick={runBatch}
                  className="mt-1 rounded-lg bg-blue-600 px-3 py-2 font-medium text-white hover:bg-blue-700"
                >
                  Bruk på alle {presets.length} presets
                </button>
                {batchResult && (
                  <p className="text-xs text-green-600 dark:text-green-400">
                    {batchResult.changedParams} parametere endret i{" "}
                    {batchResult.changedPresets} presets.
                  </p>
                )}
              </div>
            </section>

            <button
              onClick={exportAll}
              className="rounded-xl bg-zinc-800 px-4 py-3 font-medium text-white hover:bg-zinc-700 dark:bg-zinc-200 dark:text-zinc-900"
            >
              Last ned endrede filer (.hlx / .hls)
            </button>
          </div>

          {/* Høyre: valgt preset */}
          <section className="rounded-xl bg-white p-4 dark:bg-zinc-900">
            {selected ? (
              <>
                <div className="flex items-center justify-between">
                  <h2 className="truncate font-semibold">
                    {getPresetName(selected.json)}
                  </h2>
                  <button
                    onClick={() => exportPreset(selected)}
                    className="rounded-lg border border-zinc-300 px-2 py-1 text-xs hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                  >
                    Last ned .hlx
                  </button>
                </div>
                <p className="mt-1 text-xs text-zinc-500">
                  {selected.fileName} · {selectedParams.length} parametere
                  funnet
                </p>
                <div className="mt-3 max-h-[32rem] space-y-3 overflow-auto pr-1">
                  {selectedParams.map((hit) => (
                    <div
                      key={hit.path}
                      className="flex items-center gap-3 text-sm"
                    >
                      <span
                        className="w-40 truncate"
                        title={`${hit.name} — ${hit.path}`}
                      >
                        {hit.name}
                      </span>
                      <input
                        type="range"
                        min={hit.min ?? 0}
                        max={hit.max ?? 1}
                        step="0.01"
                        value={hit.value}
                        onChange={(e) => {
                          setParameterValue(hit, Number(e.target.value));
                          setPresets((prev) =>
                            prev.map((p) =>
                              p.id === selectedId ? { ...p, dirty: true } : p,
                            ),
                          );
                        }}
                        className="flex-1"
                      />
                      <input
                        type="number"
                        step="0.01"
                        value={hit.value}
                        onChange={(e) => {
                          setParameterValue(hit, Number(e.target.value));
                          setPresets((prev) =>
                            prev.map((p) =>
                              p.id === selectedId ? { ...p, dirty: true } : p,
                            ),
                          );
                        }}
                        className="w-20 rounded-lg border border-zinc-300 bg-transparent px-2 py-1 text-right dark:border-zinc-700"
                      />
                    </div>
                  ))}
                  {selectedParams.length === 0 && (
                    <p className="text-sm text-zinc-500">
                      Fant ingen numeriske parametere i denne strukturen.
                    </p>
                  )}
                </div>
              </>
            ) : (
              <p className="text-sm text-zinc-500">
                Velg et preset i listen for å redigere det enkeltvis.
              </p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
