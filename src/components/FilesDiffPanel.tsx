import { apiFetch } from "../session";
import { useEffect, useState } from "react";
import { ArrowLeft, FileCode2, FileDiff, Folder, RefreshCw } from "lucide-react";
import type { ModifiedFileRecord } from "@shared/protocol";

interface FilesDiffPanelProps {
  workspaceDir: string;
  modifiedFiles: ModifiedFileRecord[];
}

interface WorkspaceEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
}

export function FilesDiffPanel({ workspaceDir, modifiedFiles }: FilesDiffPanelProps) {
  const [tab, setTab] = useState<"diffs" | "explorer">(modifiedFiles.length > 0 ? "diffs" : "explorer");
  const [selectedDiff, setSelectedDiff] = useState<ModifiedFileRecord | null>(null);
  const [currentDir, setCurrentDir] = useState("");
  const [entries, setEntries] = useState<WorkspaceEntry[]>([]);
  const [previewFile, setPreviewFile] = useState<{ path: string; content: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadDir = async (subPath: string) => {
    setError(null);
    try {
      const res = await apiFetch(`/api/files?path=${encodeURIComponent(subPath)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Erro ao listar arquivos");
      setEntries(data.entries ?? []);
      setCurrentDir(subPath);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar pasta");
    }
  };

  const openFile = async (relPath: string) => {
    setError(null);
    try {
      const res = await apiFetch(`/api/file?path=${encodeURIComponent(relPath)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Erro ao ler arquivo");
      setPreviewFile({ path: data.path, content: data.content });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao ler arquivo");
    }
  };

  useEffect(() => {
    void loadDir("");
  }, [workspaceDir]);

  const activeDiff = selectedDiff ?? modifiedFiles[0] ?? null;

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex items-center justify-between border-b border-[#222B3A] px-2">
        <div className="flex">
          <button
            type="button"
            onClick={() => setTab("diffs")}
            className={`flex items-center gap-1.5 border-b-2 px-2.5 py-2 text-xs font-medium ${
              tab === "diffs"
                ? "border-sky-400 text-[#F0F6FC]"
                : "border-transparent text-[#8EA1BB] hover:text-[#DCE6F2]"
            }`}
          >
            <FileDiff className="h-3.5 w-3.5" />
            Alterados ({modifiedFiles.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("explorer")}
            className={`flex items-center gap-1.5 border-b-2 px-2.5 py-2 text-xs font-medium ${
              tab === "explorer"
                ? "border-sky-400 text-[#F0F6FC]"
                : "border-transparent text-[#8EA1BB] hover:text-[#DCE6F2]"
            }`}
          >
            <Folder className="h-3.5 w-3.5" />
            Workspace
          </button>
        </div>

        {tab === "explorer" && (
          <button
            type="button"
            onClick={() => void loadDir(currentDir)}
            className="rounded p-1 text-[#8EA1BB] hover:bg-[#1A2333] hover:text-[#E6EDF3]"
            title="Atualizar pasta"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-3">
        {tab === "diffs" && (
          <div className="space-y-3">
            {modifiedFiles.length === 0 ? (
              <p className="rounded-md border border-dashed border-[#263144] p-3 text-xs text-[#7D90AA]">
                Nenhum arquivo foi criado ou editado nesta sessão ainda.
              </p>
            ) : (
              <>
                <div className="space-y-1">
                  {modifiedFiles.map((f) => (
                    <button
                      key={`${f.path}-${f.timestamp}`}
                      type="button"
                      onClick={() => setSelectedDiff(f)}
                      className={`flex w-full items-center justify-between gap-2 rounded border px-2.5 py-1.5 text-left text-xs ${
                        activeDiff?.path === f.path
                          ? "border-sky-500/45 bg-sky-500/10 text-[#F0F6FC]"
                          : "border-[#222B3A] bg-[#131926] text-[#C8D4E3] hover:border-[#324056]"
                      }`}
                    >
                      <span className="truncate font-mono text-[11px]">{f.path}</span>
                      <span className="shrink-0 rounded bg-[#1B2433] px-1.5 py-0.5 text-[10px] uppercase text-[#9FB0C7]">
                        {f.tool}
                      </span>
                    </button>
                  ))}
                </div>

                {activeDiff && (
                  <div className="rounded-md border border-[#242E40] bg-[#080B10] p-2.5">
                    <div className="mb-1.5 font-mono text-[11px] font-semibold text-sky-300">
                      {activeDiff.path}
                    </div>
                    <pre className="max-h-96 overflow-auto font-mono text-[11px] leading-relaxed">
                      {activeDiff.diff.split("\n").map((line, i) => {
                        const cls = line.startsWith("+")
                          ? "text-emerald-300"
                          : line.startsWith("-")
                            ? "text-rose-300"
                            : line.startsWith("@@")
                              ? "text-sky-300"
                              : "text-[#B8C6D8]";
                        return (
                          <div key={i} className={cls}>
                            {line}
                          </div>
                        );
                      })}
                    </pre>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {tab === "explorer" && (
          <div className="space-y-2">
            {error && (
              <div className="rounded border border-rose-500/35 bg-rose-950/25 px-2.5 py-1.5 text-xs text-rose-200">
                {error}
              </div>
            )}

            <div className="flex items-center gap-1.5 text-[11px] text-[#8EA1BB]">
              {currentDir && (
                <button
                  type="button"
                  onClick={() => {
                    const parent = currentDir.split("/").slice(0, -1).join("/");
                    setPreviewFile(null);
                    void loadDir(parent);
                  }}
                  className="inline-flex items-center gap-1 rounded border border-[#263144] bg-[#151C28] px-1.5 py-0.5 text-[#D6E0EC] hover:bg-[#1C2536]"
                >
                  <ArrowLeft className="h-3 w-3" />
                  Voltar
                </button>
              )}
              <span className="truncate font-mono">/{currentDir}</span>
            </div>

            {previewFile ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="truncate font-mono text-xs text-sky-300">{previewFile.path}</span>
                  <button
                    type="button"
                    onClick={() => setPreviewFile(null)}
                    className="rounded border border-[#263144] bg-[#151C28] px-2 py-0.5 text-[11px] text-[#D6E0EC]"
                  >
                    Fechar arquivo
                  </button>
                </div>
                <pre className="max-h-[480px] overflow-auto rounded border border-[#222B3A] bg-[#080B10] p-2.5 font-mono text-[11px] text-[#D6E0EC]">
                  {previewFile.content}
                </pre>
              </div>
            ) : (
              <div className="space-y-1">
                {entries.map((entry) => (
                  <button
                    key={entry.path}
                    type="button"
                    onClick={() => (entry.isDirectory ? void loadDir(entry.path) : void openFile(entry.path))}
                    className="flex w-full items-center justify-between gap-2 rounded border border-[#222B3A] bg-[#131926] px-2.5 py-1.5 text-left text-xs hover:border-[#324056]"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      {entry.isDirectory ? (
                        <Folder className="h-3.5 w-3.5 shrink-0 text-amber-300" />
                      ) : (
                        <FileCode2 className="h-3.5 w-3.5 shrink-0 text-[#8EA1BB]" />
                      )}
                      <span className="truncate font-mono text-[11px] text-[#E6EDF3]">{entry.name}</span>
                    </div>
                    {!entry.isDirectory && (
                      <span className="shrink-0 tabular-nums font-mono text-[10px] text-[#7D90AA]">
                        {entry.size < 1024 ? `${entry.size}B` : `${(entry.size / 1024).toFixed(1)}KB`}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
