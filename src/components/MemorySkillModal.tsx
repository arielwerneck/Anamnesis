import { useState } from "react";
import { BookOpen, Plus, Sparkles, X } from "lucide-react";
import type { SkillRecord } from "@shared/protocol";

interface MemorySkillModalProps {
  initialTab: "memory" | "skills";
  memory: { global: string; project: string; globalPath: string; projectPath: string } | null;
  skills: SkillRecord[];
  onClose: () => void;
  onSaveMemory: (scope: "global" | "project", content: string) => Promise<void>;
  onSaveSkill: (name: string, description: string, content: string) => Promise<void>;
}

export function MemorySkillModal({
  initialTab,
  memory,
  skills,
  onClose,
  onSaveMemory,
  onSaveSkill,
}: MemorySkillModalProps) {
  const [tab, setTab] = useState<"memory" | "skills">(initialTab);
  const [memScope, setMemScope] = useState<"project" | "global">("project");
  const [projectMem, setProjectMem] = useState(memory?.project ?? "");
  const [globalMem, setGlobalMem] = useState(memory?.global ?? "");

  const [skillName, setSkillName] = useState("");
  const [skillDesc, setSkillDesc] = useState("");
  const [skillBody, setSkillBody] = useState("");
  const [saving, setSaving] = useState(false);

  const handleSaveMemory = async () => {
    setSaving(true);
    try {
      await onSaveMemory(memScope, memScope === "project" ? projectMem : globalMem);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSkill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!skillName.trim() || !skillBody.trim()) return;
    setSaving(true);
    try {
      await onSaveSkill(skillName, skillDesc, skillBody);
      setSkillName("");
      setSkillDesc("");
      setSkillBody("");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="flex max-h-[86vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-[#424242] bg-panel shadow-2xl">
        <div className="flex items-center justify-between border-b border-divider px-4 py-3">
          <h2 className="text-sm font-semibold text-[#f2f2f2]">Memória Persistente & Biblioteca de Skills</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="rounded p-1 text-[#ababab] hover:bg-surface-hover hover:text-[#f2f2f2]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex border-b border-divider bg-[#1b1b1b] px-4">
          <button
            type="button"
            onClick={() => setTab("memory")}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-medium ${
              tab === "memory" ? "border-sky-400 text-[#f2f2f2]" : "border-transparent text-[#ababab]"
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            Memória (MEMORY.md)
          </button>
          <button
            type="button"
            onClick={() => setTab("skills")}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-medium ${
              tab === "skills" ? "border-sky-400 text-[#f2f2f2]" : "border-transparent text-[#ababab]"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Skills ({skills.length})
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {tab === "memory" ? (
            <div className="space-y-3">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setMemScope("project")}
                  className={`rounded-md border px-3 py-1 text-xs font-medium ${
                    memScope === "project"
                      ? "border-sky-500/45 bg-sky-500/15 text-sky-200"
                      : "border-[#3a3a3a] bg-[#272727] text-[#b6b6b6]"
                  }`}
                >
                  Memória do Projeto
                </button>
                <button
                  type="button"
                  onClick={() => setMemScope("global")}
                  className={`rounded-md border px-3 py-1 text-xs font-medium ${
                    memScope === "global"
                      ? "border-sky-500/45 bg-sky-500/15 text-sky-200"
                      : "border-[#3a3a3a] bg-[#272727] text-[#b6b6b6]"
                  }`}
                >
                  Memória Global
                </button>
              </div>
              <div className="font-mono text-[11px] text-[#a0a0a0]">
                {memScope === "project" ? memory?.projectPath : memory?.globalPath}
              </div>
              <textarea
                rows={12}
                value={memScope === "project" ? projectMem : globalMem}
                onChange={(e) =>
                  memScope === "project" ? setProjectMem(e.target.value) : setGlobalMem(e.target.value)
                }
                placeholder="- Preferência: usar TypeScript estrito e responder em Português."
                className="w-full rounded-md border border-[#3c3c3c] bg-canvas p-3 font-mono text-xs text-foreground focus:border-sky-500 focus:outline-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-md border border-[#414141] bg-[#272727] px-3 py-1.5 text-xs text-[#d1d1d1]"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveMemory()}
                  className="rounded-md bg-sky-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
                >
                  {saving ? "Salvando..." : "Salvar Memória"}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {skills.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-[#d1d1d1]">Skills Cadastradas</div>
                  {skills.map((s) => (
                    <button
                      key={s.name}
                      type="button"
                      onClick={() => {
                        setSkillName(s.name);
                        setSkillDesc(s.description);
                        setSkillBody(s.content);
                      }}
                      className="w-full rounded border border-divider bg-[#262626] p-2.5 text-left hover:border-sky-500/40"
                    >
                      <div className="font-mono text-xs font-semibold text-sky-300">{s.name}</div>
                      <div className="mt-0.5 text-[11px] text-[#ababab]">{s.description}</div>
                    </button>
                  ))}
                </div>
              )}

              <form onSubmit={(e) => void handleSaveSkill(e)} className="space-y-2.5 rounded-md border border-divider bg-[#262626] p-3">
                <div className="text-xs font-semibold text-foreground">Criar ou Editar Skill (SKILL.md)</div>
                <input
                  type="text"
                  value={skillName}
                  onChange={(e) => setSkillName(e.target.value)}
                  placeholder="Nome em kebab-case (ex.: audit-react)"
                  className="w-full rounded border border-[#3c3c3c] bg-canvas px-2.5 py-1.5 font-mono text-xs text-foreground"
                />
                <input
                  type="text"
                  value={skillDesc}
                  onChange={(e) => setSkillDesc(e.target.value)}
                  placeholder="Descrição curta de quando usar a skill"
                  className="w-full rounded border border-[#3c3c3c] bg-canvas px-2.5 py-1.5 text-xs text-foreground"
                />
                <textarea
                  rows={6}
                  value={skillBody}
                  onChange={(e) => setSkillBody(e.target.value)}
                  placeholder="Instruções em Markdown..."
                  className="w-full rounded border border-[#3c3c3c] bg-canvas p-2.5 font-mono text-xs text-foreground"
                />
                <button
                  type="submit"
                  disabled={saving || !skillName.trim() || !skillBody.trim()}
                  className="inline-flex items-center gap-1 rounded bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-45"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Salvar Skill
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
