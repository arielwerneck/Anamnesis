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
      <div className="flex max-h-[86vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-[#2D3A4F] bg-[#10151F] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#222B3A] px-4 py-3">
          <h2 className="text-sm font-semibold text-[#F0F6FC]">Memória Persistente & Biblioteca de Skills</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-[#8EA1BB] hover:bg-[#1A2333] hover:text-[#F0F6FC]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex border-b border-[#222B3A] bg-[#0D121B] px-4">
          <button
            type="button"
            onClick={() => setTab("memory")}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-medium ${
              tab === "memory" ? "border-sky-400 text-[#F0F6FC]" : "border-transparent text-[#8EA1BB]"
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            Memória (MEMORY.md)
          </button>
          <button
            type="button"
            onClick={() => setTab("skills")}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-medium ${
              tab === "skills" ? "border-sky-400 text-[#F0F6FC]" : "border-transparent text-[#8EA1BB]"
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
                      : "border-[#263144] bg-[#151C28] text-[#9FB0C7]"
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
                      : "border-[#263144] bg-[#151C28] text-[#9FB0C7]"
                  }`}
                >
                  Memória Global
                </button>
              </div>
              <div className="font-mono text-[11px] text-[#7D90AA]">
                {memScope === "project" ? memory?.projectPath : memory?.globalPath}
              </div>
              <textarea
                rows={12}
                value={memScope === "project" ? projectMem : globalMem}
                onChange={(e) =>
                  memScope === "project" ? setProjectMem(e.target.value) : setGlobalMem(e.target.value)
                }
                placeholder="- Preferência: usar TypeScript estrito e responder em Português."
                className="w-full rounded-md border border-[#283347] bg-[#0B0E14] p-3 font-mono text-xs text-[#E6EDF3] focus:border-sky-500 focus:outline-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-md border border-[#2B374C] bg-[#151C28] px-3 py-1.5 text-xs text-[#C8D4E3]"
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
                  <div className="text-xs font-semibold text-[#C8D4E3]">Skills Cadastradas</div>
                  {skills.map((s) => (
                    <button
                      key={s.name}
                      type="button"
                      onClick={() => {
                        setSkillName(s.name);
                        setSkillDesc(s.description);
                        setSkillBody(s.content);
                      }}
                      className="w-full rounded border border-[#222B3A] bg-[#141B27] p-2.5 text-left hover:border-sky-500/40"
                    >
                      <div className="font-mono text-xs font-semibold text-sky-300">{s.name}</div>
                      <div className="mt-0.5 text-[11px] text-[#8EA1BB]">{s.description}</div>
                    </button>
                  ))}
                </div>
              )}

              <form onSubmit={(e) => void handleSaveSkill(e)} className="space-y-2.5 rounded-md border border-[#222B3A] bg-[#141B27] p-3">
                <div className="text-xs font-semibold text-[#E6EDF3]">Criar ou Editar Skill (SKILL.md)</div>
                <input
                  type="text"
                  value={skillName}
                  onChange={(e) => setSkillName(e.target.value)}
                  placeholder="Nome em kebab-case (ex.: audit-react)"
                  className="w-full rounded border border-[#283347] bg-[#0B0E14] px-2.5 py-1.5 font-mono text-xs text-[#E6EDF3]"
                />
                <input
                  type="text"
                  value={skillDesc}
                  onChange={(e) => setSkillDesc(e.target.value)}
                  placeholder="Descrição curta de quando usar a skill"
                  className="w-full rounded border border-[#283347] bg-[#0B0E14] px-2.5 py-1.5 text-xs text-[#E6EDF3]"
                />
                <textarea
                  rows={6}
                  value={skillBody}
                  onChange={(e) => setSkillBody(e.target.value)}
                  placeholder="Instruções em Markdown..."
                  className="w-full rounded border border-[#283347] bg-[#0B0E14] p-2.5 font-mono text-xs text-[#E6EDF3]"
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
