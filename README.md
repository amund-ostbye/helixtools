# HelixTools

Verktøy for Line 6 Helix-filer (.hlx / .hls / .hlb) — alt behandles lokalt i
nettleseren, ingenting lastes opp.

## Funksjoner

- **Last inn setlist (.hls/.hlb) og/eller presets (.hlx)** — dra filer inn i vinduet
  eller klikk for å velge. Støtter også zlib+Base64 envelope-formatet fra HX Edit 3.8
- **Setlist-visning** — presets i rekkefølge; klikk for å velge aktivt preset
- **Batch-redigering** — endre en parameter (f.eks. Volume) på tvers av alle presets,
  som delta eller absolutt verdi
- **Enkeltvisning** — juster hver numeriske parameter med slider eller tallfelt
- **Eksport** — last ned endrede presets som .hlx, eller hele setlisten

## Oppsett

```bash
npm install
npm run dev     # http://localhost:3000
```

## Kommandoer

```bash
npm run build   # produksjonsbygg
npm run start   # kjør produksjonsbygget
npm run lint    # eslint
```

Bygget med [Next.js](https://nextjs.org). Parsing og redigering av Helix-JSON ligger i
`src/lib/helix.ts`.
