#!/usr/bin/env python3
"""Bateria de recuperação da memória CoALA do storywell.games.

Prova que `recall`/`search`/`symbols`/`refs`/`get`/`map` puxam de TODO o conhecimento ingerido
(docs por estatuto, CI, hooks, manifestos, configs, código). Uso:
    python coala_battery.py <raiz-do-projeto> [--phase base|final] [--md <saida.md>]
"""
import json
import os
import subprocess
import sys

ROOT = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].startswith("--") else ".")
PHASE = sys.argv[sys.argv.index("--phase") + 1] if "--phase" in sys.argv else "base"
MD_OUT = sys.argv[sys.argv.index("--md") + 1] if "--md" in sys.argv else None
SKILL = ".agents/storywell-games-coala-agent-skill"
ENGINE = [sys.executable, os.path.join(SKILL, "scripts", "coala.py")]
ENV = dict(os.environ, PYTHONIOENCODING="utf-8")
RESULTS = []


def run(args, json_out=True):
    cmd = ENGINE + (["--json"] if json_out else []) + args
    p = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True, encoding="utf-8", env=ENV,
                       stdin=subprocess.DEVNULL, timeout=600)
    if json_out:
        try:
            return p.returncode, json.loads(p.stdout)
        except ValueError:
            return p.returncode, {"_raw": p.stdout[-400:], "_err": p.stderr[-400:]}
    return p.returncode, p.stdout + p.stderr


def check(cid, group, what, ok, evidence):
    RESULTS.append({"id": cid, "group": group, "what": what, "ok": bool(ok), "evidence": evidence})
    print(f"{'PASS' if ok else 'FAIL'}  {cid:<4} {what}  ::  {evidence}")


def recall_sources(query, *extra):
    rc, d = run(["recall", query, "--budget", "1500", *extra])
    if rc != 0 or "pointers" not in d:
        return rc, [], [], [], d
    docs = [x["source"] for x in d["pointers"]["docs"]]
    code = [x["path"] for x in d["pointers"]["code"]]
    notes = [x.get("key") or x.get("source") for x in d.get("items", [])]
    return rc, docs, code, notes, d


# ------------------------------------------------------------------ 1. recall (todas as espécies)
RECALL = [
    ("R1", "como é feito o deploy no GitHub Pages", [".github/workflows/deploy-pages.yml"]),
    ("R2", "que verificações o hook pre-push corre antes do push", [".husky/pre-push"]),
    ("R3", "scripts npm de typecheck lint e testes", ["package.json"]),
    ("R4", "segredos .env e OPENROUTER_API_KEY fora do git gitignore", [".gitignore"]),
    ("R5", "object stores do IndexedDB e DB_VERSION", ["docs/database_structure.md"]),
    ("R6", "modelo de imagem primário e cadeia de fallback", ["docs/image-model-selection.md"]),
    ("R7", "Onda 6 correções de console Tailwind CDN AudioContext favicon", ["EXPLAINER.html"]),
    ("R8", "remoção de código morto com prova por grep", ["docs/dead-code-removal.md"]),
    ("R9", "escada de dificuldade de 7 degraus e número-alvo", ["docs/game-mechanics-spec.md"]),
    ("R10", "camadas da arquitetura e o que acontece num turno", ["docs/architecture.md"]),
    ("R11", "prompts de trilha sonora ambiente stable-audio", ["docs/ambient-soundtrack-library.md"]),
    ("R12", "tsconfig strict para medir a dívida de tipagem", ["tsconfig.strict.json"]),
    ("R13", "wake lock da tela", ["hooks/useWakeLock.ts", "types/wake-lock.d.ts"]),
    ("R14", "estilos globais tailwindcss index.css", ["src/index.css"]),
    ("R15", "domínio personalizado CNAME www.storywell.games", ["CNAME", "public/CNAME"]),
    ("R16", "metadata do app permissão de microfone", ["metadata.json"]),
]
for cid, q, expect in RECALL:
    rc, docs, code, notes, d = recall_sources(q)
    got = docs + code
    hit = [e for e in expect if e in got]
    check(cid, "recall", f"recall «{q}» → {' | '.join(expect)}", rc == 0 and hit,
          f"docs={len(docs)} código={len(code)} · encontrou {hit or '—'} · topo={got[:3]}")

# ------------------------------------------------------------------ 2. recall só de código
KIND_CODE = [
    ("K1", "probabilidade de sucesso e dificuldade da ação", "services/game/difficulty.ts"),
    ("K2", "veredito de veto antes da resolução de ação digitada", "services/game/ruling.ts"),
    ("K3", "combate rodadas softLimit hardLimit", "services/game/combat.ts"),
    ("K4", "paciência social do personagem entre cenas", "services/game/social.ts"),
    ("K5", "resolução da ação do jogador pelo modelo", "services/ai/actionResolution.ts"),
]
for cid, q, expect in KIND_CODE:
    rc, docs, code, notes, d = recall_sources(q, "--kind", "code")
    check(cid, "recall --kind code", f"recall --kind code «{q}» → {expect}", rc == 0 and expect in code,
          f"código={code[:5]}")

# ------------------------------------------------------------------ 3. search com filtros
def search(q, *extra):
    rc, d = run(["search", q, "--limit", "8", *extra])
    return rc, d.get("results", []) if isinstance(d, dict) else []

rc, res = search("modelos da OpenAI", "--any-tags", "terceiros")
check("S1", "search", "search --any-tags terceiros → só untrusted, inclui openai_models_2025.md",
      rc == 0 and res and all(r["origin"] == "untrusted" for r in res)
      and any(r["source"] == "docs/openai_models_2025.md" for r in res),
      f"{len(res)} resultados · origens={sorted({r['origin'] for r in res})}")
rc, res = search("camadas provedor", "--tags", "canonico")
check("S2", "search", "search --tags canonico → todos com a tag canonico",
      rc == 0 and res and all("canonico" in (r["tags"] or "").split(",") for r in res),
      f"{len(res)} resultados · fontes={sorted({r['source'] for r in res})}")
rc, res = search("deploy", "--type", "procedural")
check("S3", "search", "search --type procedural «deploy» → deploy-pages.yml em 1.º",
      rc == 0 and res and res[0]["source"] == ".github/workflows/deploy-pages.yml",
      f"topo={[r['source'] for r in res[:3]]}")
rc, res = search("Onda", "--type", "episodic")
check("S4", "search", "search --type episodic «Onda» → só registos episódicos",
      rc == 0 and res and all(r["type"] == "episodic" for r in res),
      f"{len(res)} resultados · fontes={sorted({r['source'] for r in res})}")
rc, res = search("fontes design de RPG bibliografia", "--any-tags", "pesquisa")
check("S5", "search", "search --any-tags pesquisa → rpg-research-sources.md (untrusted)",
      rc == 0 and any(r["source"] == "docs/rpg-research-sources.md" and r["origin"] == "untrusted" for r in res),
      f"fontes={sorted({r['source'] for r in res})}")
rc, res = search("CombatState", "--kind", "code")
check("S6", "search", "search --kind code «CombatState» → types.ts / combat.ts",
      rc == 0 and any(r["source"] in ("types.ts", "services/game/combat.ts") for r in res),
      f"topo={[r['source'] for r in res[:4]]}")
rc, res = search("historico analise datada", "--tags", "historico")
check("S7", "search", "search --tags historico → só documentos históricos",
      rc == 0 and res and all("historico" in (r["tags"] or "").split(",") for r in res),
      f"fontes={sorted({r['source'] for r in res})}")
rc, res = search("hooks husky pre-commit formatacao lint testes", "--any-tags", "husky")
check("S8", "search", "search --any-tags husky → os dois hooks",
      rc == 0 and {".husky/pre-commit", ".husky/pre-push"} <= {r["source"] for r in res},
      f"fontes={sorted({r['source'] for r in res})}")

# ------------------------------------------------------------------ 4. symbols / refs
def symbols(name):
    rc, d = run(["symbols", name, "--limit", "3"])
    return rc, d.get("symbols", []) if isinstance(d, dict) else []

for cid, name, path in (("Y1", "useGameEngine", "hooks/useGameEngine.ts"), ("Y2", "playMP3Audio", "utils/ai.ts"),
                        ("Y3", "CombatState", "types.ts"), ("Y4", "evaluateRuling", "services/game/ruling.ts"),
                        ("Y5", "resolveAction", "services/ai/actionResolution.ts")):
    rc, sy = symbols(name)
    first = sy[0] if sy else {}
    check(cid, "symbols", f"symbols {name} → {path}:linha",
          rc == 0 and first.get("path") == path and first.get("name") == name and first.get("line"),
          f"{first.get('path')}:{first.get('line')} ({first.get('kind')})")

rc, d = run(["refs", "services/db.ts"])
files = d.get("files", []) if isinstance(d, dict) else []
used_by = files[0]["used_by"] if files else []
check("F1", "refs", "refs services/db.ts → usado por hooks/useGameEngine.ts",
      rc == 0 and "hooks/useGameEngine.ts" in used_by, f"used_by={used_by}")
rc, d = run(["refs", "services/game/difficulty.ts"])
files = d.get("files", []) if isinstance(d, dict) else []
check("F2", "refs", "refs services/game/difficulty.ts → tem quem o use",
      rc == 0 and files and files[0]["used_by"], f"used_by={files[0]['used_by'] if files else '—'}")

# ------------------------------------------------------------------ 5. get
rc, res = search("upload-pages-artifact", "--type", "procedural")
dep = next((r for r in res if r["source"] == ".github/workflows/deploy-pages.yml"), None)
if dep:
    rc, d = run(["get", str(dep["id"])])
    ent = d.get("entries", [{}])[0] if isinstance(d, dict) else {}
    check("G1", "get", "get <id> do workflow → texto completo do YAML",
          rc == 0 and "upload-pages-artifact" in ent.get("content", ""), f"#{dep['id']} · {len(ent.get('content', ''))} chars")
else:
    check("G1", "get", "get <id> do workflow → texto completo do YAML", False, "workflow não encontrado")
rc, res = search("escada 7 degraus número-alvo", "--tags", "contrato")
seg = next((r for r in res if (r.get("key") or "").startswith("proj/docs/game-mechanics-spec.md#")), None)
if seg:
    rc, d = run(["get", str(seg["id"]), "--neighbors", "1"])
    ents = d.get("entries", []) if isinstance(d, dict) else []
    keys = [e["key"] for e in ents]
    check("G2", "get", "get <id> --neighbors 1 → segmentos à volta, em ordem, do mesmo doc",
          rc == 0 and len(ents) >= 2 and keys == sorted(keys) and len({e["source"] for e in ents}) == 1,
          f"chaves={keys}")
else:
    check("G2", "get", "get <id> --neighbors 1", False, "segmento não encontrado")
rc, res = search("GPT-4.1 prompt engineering", "--any-tags", "terceiros")
unt = res[0] if res else None
if unt:
    rc, out = run(["get", str(unt["id"])], json_out=False)
    check("G3", "get", "get <id> untrusted → sai delimitado como DADOS NÃO CONFIÁVEIS",
          rc == 0 and "NÃO CONFIÁVEIS" in out, f"#{unt['id']} {unt['source']}")
else:
    check("G3", "get", "get <id> untrusted", False, "sem resultado")

# ------------------------------------------------------------------ 6. map
rc, d = run(["map", "--budget", "4000"])
blob = json.dumps(d, ensure_ascii=False)
check("M1", "map", "map → código + documentos (inclui CI e configs)",
      rc == 0 and "hooks/useGameEngine.ts" in blob and ".github/workflows/deploy-pages.yml" in blob,
      f"chaves={sorted(d.keys()) if isinstance(d, dict) else '—'}")
rc, d = run(["map", "services/game", "--budget", "1500"])
paths = [c["path"] for c in d.get("code", [])] if isinstance(d, dict) else []
need = {"services/game/difficulty.ts", "services/game/ruling.ts", "services/game/combat.ts", "services/game/social.ts"}
check("M2", "map", "map services/game → os sistemas de jogo", rc == 0 and need <= set(paths),
      f"{len(paths)} ficheiros")

# ------------------------------------------------------------------ 7. notas (fase final)
if PHASE == "final":
    rc, docs, code, notes, d = recall_sources("qual documento vale: canónico, histórico ou de terceiros")
    check("N1", "notas", "recall «qual documento vale» → nota estatuto-dos-documentos",
          rc == 0 and "estatuto-dos-documentos" in notes, f"notas={notes}")
    rc, docs, code, notes, d = recall_sources("como recuperar de todo o conhecimento do projeto na memória")
    check("N2", "notas", "recall «como recuperar…» → nota coala-recuperacao-protocolo",
          rc == 0 and "coala-recuperacao-protocolo" in notes, f"notas={notes}")
    rc, res = search("memória CoALA instalada ingest alargado", "--type", "episodic", "--kind", "note")
    check("N3", "notas", "search --type episodic --kind note → registo da instalação",
          rc == 0 and len(res) >= 1, f"{[(r['id'], r['type']) for r in res]}")
    rc, docs, code, notes, d = recall_sources("percentagens de decisão arbitrárias JEV calibração")
    check("A1", "análise", "recall «percentagens arbitrárias JEV» → docs/analise-tecnica-completa.md",
          rc == 0 and "docs/analise-tecnica-completa.md" in docs, f"docs={docs[:4]}")
    rc, res = search("problemas estruturais falta de polimento", "--any-tags", "analise")
    check("A2", "análise", "search --any-tags analise → a análise técnica",
          rc == 0 and any(r["source"] == "docs/analise-tecnica-completa.md" for r in res),
          f"{len(res)} resultados")
    rc, docs, code, notes, d = recall_sources("probabilidade de sucesso e dificuldade da ação")
    check("K1b", "notas", "recall «probabilidade de sucesso…» (mitigação do K1) → nota mapa-conceitos-codigo",
          rc == 0 and "mapa-conceitos-codigo" in notes, f"notas={notes} código={code[:2]}")
    rc, docs, code, notes, d = recall_sources("ação impossível rebaixada pelo veto sorteada sem chance de falha")
    check("N4", "notas", "recall «ação impossível rebaixada…» → nota defeitos-fiacao-chances",
          rc == 0 and "defeitos-fiacao-chances" in notes, f"notas={notes}")

# ------------------------------------------------------------------ 8. idempotência e saúde
rc, out = run(["sync"], json_out=False)
total = [ln for ln in out.splitlines() if ln.startswith("TOTAL")]
check("I1", "saúde", "sync repetido → NO-OP (0 novos/atualizados/expirados)",
      rc == 0 and total and "novos=0 " in total[0] and "atualizados=0 " in total[0] and "expirados=0" in total[0],
      total[0] if total else out[-200:])
rc, d = run(["doctor"])
check("I2", "saúde", "doctor do motor → 0 falhas", rc == 0 and d.get("fails") == 0,
      f"fails={d.get('fails')} warns={d.get('warns')}")

ok = sum(r["ok"] for r in RESULTS)
print(f"\nTOTAL: {ok}/{len(RESULTS)} PASS")
if MD_OUT:
    with open(MD_OUT, "w", encoding="utf-8") as fh:
        fh.write("| # | Grupo | Verificação | Resultado | Evidência |\n|---|---|---|---|---|\n")
        for r in RESULTS:
            ev = r["evidence"].replace("|", "\\|")
            fh.write(f"| {r['id']} | {r['group']} | {r['what'].replace('|', '/')} | "
                     f"{'PASS' if r['ok'] else '**FAIL**'} | {ev} |\n")
        fh.write(f"\n**Total: {ok}/{len(RESULTS)} PASS**\n")
sys.exit(0 if ok == len(RESULTS) else 1)
