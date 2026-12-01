import fs from "node:fs/promises";
import path from "node:path";
import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import type { SkillRecord } from "../../shared/protocol.js";
import type { HarnessBridge } from "./shared-state.js";

function htmlToReadableText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, "\n\n## $2\n")
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, "\n- $1")
    .replace(/<(p|div|section|article|br|tr)[^>]*>/gi, "\n")
    .replace(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, "$2 ($1)")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/<[^>]+>/g, "")
    .trim();
}

async function readIfExists(filePath: string): Promise<string> {
  try {
    return await fs.readFile(filePath, "utf8");
  } catch {
    return "";
  }
}

export function getMemoryPaths(bridge: HarnessBridge) {
  return {
    globalPath: path.join(bridge.dataDir, "memory", "MEMORY.md"),
    projectPath: path.join(bridge.workspaceDir, ".pi", "MEMORY.md"),
  };
}

export async function readAllSkills(bridge: HarnessBridge): Promise<SkillRecord[]> {
  const roots = [
    path.join(bridge.dataDir, "skills"),
    path.join(bridge.workspaceDir, ".pi", "skills"),
  ];
  const skills: SkillRecord[] = [];
  const seen = new Set<string>();

  for (const root of roots) {
    let entries: string[] = [];
    try {
      entries = await fs.readdir(root);
    } catch {
      continue;
    }

    for (const dirName of entries) {
      const skillFile = path.join(root, dirName, "SKILL.md");
      const raw = await readIfExists(skillFile);
      if (!raw) continue;

      let name = dirName;
      let description = "";
      let body = raw;

      const fmMatch = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
      if (fmMatch) {
        const yaml = fmMatch[1];
        body = fmMatch[2].trim();
        const nMatch = yaml.match(/^name:\s*["']?(.+?)["']?$/m);
        const dMatch = yaml.match(/^description:\s*["']?(.+?)["']?$/m);
        if (nMatch) name = nMatch[1].trim();
        if (dMatch) description = dMatch[1].trim();
      }

      if (!seen.has(name)) {
        seen.add(name);
        skills.push({ name, description, content: body, path: skillFile });
      }
    }
  }

  return skills;
}

const STATIC_HARNESS_SECTION = [
  "Você está operando dentro do Anamnesis (harness autônomo baseado no Pi com GUI estruturada em Português).",
  "Sempre que a tarefa envolver múltiplos passos, registre e atualize o progresso com todo_write.",
  "Para tarefas visuais ou controle de aplicativos no Windows, use pc_screenshot (Set-of-Marks) antes de pc_click/pc_type.",
  "Para análises grandes, revisões ou frentes independentes, considere delegar via spawn_subagent ou run_subagents_parallel.",
].join("\n");

export function createClaudeToolsExtension(bridge: HarnessBridge): ExtensionFactory {
  return (pi) => {
    let memoryInitialized = false;
    let frozenMemorySection: string | undefined;
    let lastDeliveredMemory = "";

    const loadMemorySection = async (): Promise<string | undefined> => {
      const { globalPath, projectPath } = getMemoryPaths(bridge);
      const [globalMem, projectMem] = await Promise.all([
        readIfExists(globalPath),
        readIfExists(projectPath),
      ]);

      const parts: string[] = [];
      if (globalMem.trim()) {
        parts.push(`### Memória Global (${globalPath})\n${globalMem.trim().slice(0, 2500)}`);
      }
      if (projectMem.trim()) {
        parts.push(`### Memória do Projeto (${projectPath})\n${projectMem.trim().slice(0, 2500)}`);
      }
      return parts.length > 0 ? parts.join("\n\n") : undefined;
    };

    const syncFrozenMemorySection = (sections: Record<string, string>) => {
      sections["anamnesis_harness"] = STATIC_HARNESS_SECTION;
      if (frozenMemorySection !== undefined) {
        sections["anamnesis_memory"] = frozenMemorySection;
      } else {
        delete sections["anamnesis_memory"];
      }
    };

    pi.on("session_start", async () => {
      frozenMemorySection = await loadMemorySection();
      lastDeliveredMemory = frozenMemorySection ?? "";
      memoryInitialized = true;
    });

    pi.on("before_agent_start", async (event) => {
      if (!memoryInitialized) {
        frozenMemorySection = await loadMemorySection();
        lastDeliveredMemory = frozenMemorySection ?? "";
        memoryInitialized = true;
        syncFrozenMemorySection(event.systemPromptOptions.sections);
        return undefined;
      }

      // Freeze system prompt sections for the lifetime of the session so mid-run
      // memory edits do not invalidate the provider prefix cache.
      syncFrozenMemorySection(event.systemPromptOptions.sections);
      const currentMemory = (await loadMemorySection()) ?? "";
      if (currentMemory === lastDeliveredMemory) {
        return undefined;
      }
      lastDeliveredMemory = currentMemory;
      const body = currentMemory || "(Memória persistente esvaziada nesta sessão.)";
      return {
        message: {
          customType: "system-reminder",
          content: `<system-reminder>\n[Atualização de MEMORY.md nesta sessão]\n${body}\n</system-reminder>`,
          display: false,
        },
      };
    });

    pi.registerTool({
      name: "web_fetch",
      label: "Buscar Página Web",
      description: "Faz download de uma URL HTTP/HTTPS e extrai o conteúdo textual limpo em formato legível.",
      promptSnippet: "Fetch an HTTP/HTTPS URL and extract clean readable text content",
      parameters: Type.Object({
        url: Type.String({ description: "URL completa começando com http:// ou https://" }),
        maxChars: Type.Optional(Type.Number({ description: "Limite máximo de caracteres (padrão 18000)." })),
      }),
      async execute(_toolCallId, params, signal) {
        const res = await fetch(params.url, {
          signal,
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Anamnesis/1.0",
            Accept: "text/html,application/json,text/plain;q=0.9,*/*;q=0.8",
          },
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} ${res.statusText} ao acessar ${params.url}`);
        }
        const contentType = res.headers.get("content-type") ?? "";
        const raw = await res.text();
        const limit = Math.max(500, Math.min(40000, params.maxChars ?? 18000));
        const text = contentType.includes("html") ? htmlToReadableText(raw) : raw.trim();
        const clipped = text.length > limit ? `${text.slice(0, limit)}\n\n[...truncado em ${limit} chars]` : text;
        return {
          content: [{ type: "text", text: clipped || "(conteúdo vazio)" }],
          details: { url: params.url, status: res.status, length: text.length },
        };
      },
    });

    pi.registerTool({
      name: "web_search",
      label: "Pesquisar na Web",
      description: "Realiza busca na web (DuckDuckGo HTML) sem precisar de API key e retorna títulos, URLs e resumos.",
      promptSnippet: "Search the web without API keys and return matching URLs and snippets",
      parameters: Type.Object({
        query: Type.String({ description: "Termos da pesquisa." }),
        maxResults: Type.Optional(Type.Number({ description: "Quantidade máxima de resultados (padrão 6)." })),
      }),
      async execute(_toolCallId, params, signal) {
        const maxResults = Math.max(1, Math.min(12, params.maxResults ?? 6));
        const endpoint = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(params.query)}`;
        const res = await fetch(endpoint, {
          signal,
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Anamnesis/1.0",
          },
        });
        if (!res.ok) {
          throw new Error(`Erro na busca web: HTTP ${res.status}`);
        }
        const html = await res.text();
        const results: Array<{ title: string; url: string; snippet: string }> = [];
        const linkRegex = /<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
        const snippetRegex = /<a[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/a>|<div[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/div>/gi;

        const links: Array<{ url: string; title: string }> = [];
        let m: RegExpExecArray | null;
        while ((m = linkRegex.exec(html)) !== null && links.length < maxResults) {
          let href = m[1];
          const uddg = href.match(/[?&]uddg=([^&]+)/);
          if (uddg) {
            href = decodeURIComponent(uddg[1]);
          }
          links.push({ url: href, title: decodeHtmlEntities(m[2]) });
        }

        const snippets: string[] = [];
        while ((m = snippetRegex.exec(html)) !== null && snippets.length < maxResults) {
          snippets.push(decodeHtmlEntities(m[1] || m[2] || ""));
        }

        for (let i = 0; i < links.length; i++) {
          results.push({
            title: links[i].title,
            url: links[i].url,
            snippet: snippets[i] ?? "",
          });
        }

        if (results.length === 0) {
          return {
            content: [{ type: "text", text: `Nenhum resultado encontrado para "${params.query}".` }],
            details: { query: params.query, count: 0, results },
          };
        }

        const formatted = results
          .map((r, i) => `${i + 1}. **${r.title}**\n   ${r.url}\n   ${r.snippet}`)
          .join("\n\n");
        return {
          content: [{ type: "text", text: formatted }],
          details: { query: params.query, count: results.length, results },
        };
      },
    });

    pi.registerTool({
      name: "memory_read",
      label: "Ler Memória Persistente",
      description: "Lê a memória persistente global ou do projeto atual (MEMORY.md).",
      promptSnippet: "Read persistent global or project memory (MEMORY.md)",
      parameters: Type.Object({
        scope: Type.Optional(Type.Union([Type.Literal("global"), Type.Literal("project"), Type.Literal("all")])),
      }),
      async execute(_toolCallId, params) {
        const scope = params.scope ?? "all";
        const { globalPath, projectPath } = getMemoryPaths(bridge);
        const sections: string[] = [];
        if (scope === "global" || scope === "all") {
          const g = await readIfExists(globalPath);
          sections.push(`# Memória Global (${globalPath})\n${g.trim() || "(vazia)"}`);
        }
        if (scope === "project" || scope === "all") {
          const p = await readIfExists(projectPath);
          sections.push(`# Memória do Projeto (${projectPath})\n${p.trim() || "(vazia)"}`);
        }
        return {
          content: [{ type: "text", text: sections.join("\n\n---\n\n") }],
          details: { scope },
        };
      },
    });

    pi.registerTool({
      name: "memory_write",
      label: "Salvar na Memória Persistente",
      description: "Grava ou acrescenta fatos e preferências duráveis na memória global ou do projeto (MEMORY.md).",
      promptSnippet: "Save or append durable facts, decisions, or preferences to persistent MEMORY.md",
      parameters: Type.Object({
        content: Type.String({ description: "Conteúdo em Markdown a salvar." }),
        mode: Type.Optional(Type.Union([Type.Literal("append"), Type.Literal("replace")])),
        scope: Type.Optional(Type.Union([Type.Literal("global"), Type.Literal("project")])),
      }),
      async execute(_toolCallId, params) {
        const { globalPath, projectPath } = getMemoryPaths(bridge);
        const target = (params.scope ?? "project") === "global" ? globalPath : projectPath;
        await fs.mkdir(path.dirname(target), { recursive: true });
        const mode = params.mode ?? "append";
        let finalContent = params.content.trim();
        if (mode === "append") {
          const existing = (await readIfExists(target)).trim();
          finalContent = existing ? `${existing}\n\n${finalContent}` : finalContent;
        }
        await fs.writeFile(target, `${finalContent}\n`, "utf8");
        bridge.emit("memory:updated", { scope: params.scope ?? "project", path: target });
        return {
          content: [{ type: "text", text: `Memória salva em ${target} (modo ${mode}).` }],
          details: { path: target, mode },
        };
      },
    });

    pi.registerTool({
      name: "memory_delete",
      label: "Remover da Memória",
      description: "Remove entradas da memória persistente que correspondam ao termo informado, ou '*' para limpar tudo.",
      promptSnippet: "Delete matching lines from persistent MEMORY.md",
      parameters: Type.Object({
        query: Type.String({ description: "Texto a remover ou '*' para limpar." }),
        scope: Type.Optional(Type.Union([Type.Literal("global"), Type.Literal("project")])),
      }),
      async execute(_toolCallId, params) {
        const { globalPath, projectPath } = getMemoryPaths(bridge);
        const target = (params.scope ?? "project") === "global" ? globalPath : projectPath;
        const existing = await readIfExists(target);
        if (!existing) {
          return {
            content: [{ type: "text", text: `Memória em ${target} já estava vazia.` }],
            details: { removed: 0 as number | "all" },
          };
        }
        if (params.query.trim() === "*") {
          await fs.writeFile(target, "", "utf8");
          bridge.emit("memory:updated", { scope: params.scope ?? "project", path: target });
          return {
            content: [{ type: "text", text: `Memória em ${target} limpa.` }],
            details: { removed: "all" as number | "all" },
          };
        }
        const q = params.query.toLowerCase();
        const lines = existing.split(/\r?\n/);
        const kept = lines.filter((line) => !line.toLowerCase().includes(q));
        const removed = lines.length - kept.length;
        await fs.writeFile(target, kept.join("\n"), "utf8");
        bridge.emit("memory:updated", { scope: params.scope ?? "project", path: target });
        return {
          content: [{ type: "text", text: `Removidas ${removed} linha(s) contendo "${params.query}" de ${target}.` }],
          details: { removed: removed as number | "all" },
        };
      },
    });

    pi.registerTool({
      name: "list_skills",
      label: "Listar Skills Disponíveis",
      description: "Lista todas as skills (SKILL.md) disponíveis na biblioteca global do Anamnesis e no projeto.",
      promptSnippet: "List reusable skills (SKILL.md) available globally and in the workspace",
      parameters: Type.Object({}),
      async execute() {
        const skills = await readAllSkills(bridge);
        if (skills.length === 0) {
          return {
            content: [{ type: "text", text: "Nenhuma skill cadastrada ainda." }],
            details: { count: 0, skills },
          };
        }
        const text = skills
          .map((s) => `- **${s.name}**: ${s.description || "(sem descrição)"}\n  Arquivo: ${s.path}`)
          .join("\n");
        return { content: [{ type: "text", text }], details: { count: skills.length, skills } };
      },
    });

    pi.registerTool({
      name: "save_skill",
      label: "Salvar Skill Reutilizável",
      description: "Cria ou atualiza uma skill reutilizável no formato SKILL.md em data/skills/<nome>/SKILL.md.",
      promptSnippet: "Create or update a reusable SKILL.md procedure in Anamnesis skills library",
      parameters: Type.Object({
        name: Type.String({ description: "Nome curto em kebab-case (ex.: deploy-docker)." }),
        description: Type.String({ description: "Quando e por que usar esta skill." }),
        content: Type.String({ description: "Instruções passo a passo em Markdown." }),
      }),
      async execute(_toolCallId, params) {
        const slug = params.name
          .toLowerCase()
          .replace(/[^a-z0-9-_]+/g, "-")
          .replace(/^-+|-+$/g, "") || "custom-skill";
        const skillDir = path.join(bridge.dataDir, "skills", slug);
        const skillFile = path.join(skillDir, "SKILL.md");
        await fs.mkdir(skillDir, { recursive: true });
        const doc = `---\nname: ${slug}\ndescription: ${JSON.stringify(params.description)}\n---\n\n${params.content.trim()}\n`;
        await fs.writeFile(skillFile, doc, "utf8");
        bridge.emit("skills:updated", { name: slug, path: skillFile });
        return {
          content: [{ type: "text", text: `Skill "${slug}" salva em ${skillFile}.` }],
          details: { name: slug, path: skillFile },
        };
      },
    });
  };
}
