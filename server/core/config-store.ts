import fs from "node:fs/promises";
import path from "node:path";
import type {
  LocalModelDefinition,
  McpServerSetting,
  PermissionMode,
  ProviderSettings,
  ProviderStatusInfo,
  ThinkingLevel,
} from "../../shared/protocol.js";

export type CloudProviderId = "anthropic" | "openai" | "google" | "openrouter";

export interface StoredConfig {
  workspaceDir: string;
  activeProvider?: string;
  activeModelId?: string;
  thinkingLevel: ThinkingLevel;
  permissionMode: PermissionMode;
  computerUseEnabled: boolean;
  apiKeys: Partial<Record<CloudProviderId | "custom", string>>;
  ollamaBaseUrl: string;
  lmstudioBaseUrl: string;
  customBaseUrl: string;
  customModels: LocalModelDefinition[];
  mcpServers: McpServerSetting[];
}

const ENV_KEY_MAP: Record<CloudProviderId, string[]> = {
  anthropic: ["ANTHROPIC_API_KEY"],
  openai: ["OPENAI_API_KEY"],
  google: ["GEMINI_API_KEY", "GOOGLE_API_KEY"],
  openrouter: ["OPENROUTER_API_KEY"],
};

export function maskSecret(secret: string | undefined): string | undefined {
  if (!secret) return undefined;
  const trimmed = secret.trim();
  if (!trimmed) return undefined;
  if (trimmed.length <= 8) return "••••••••";
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

export class ConfigStore {
  readonly configPath: string;
  readonly mcpPath: string;
  private config: StoredConfig;

  constructor(
    readonly dataDir: string,
    readonly agentDir: string,
    defaultWorkspaceDir: string,
  ) {
    this.configPath = path.join(dataDir, "config.json");
    this.mcpPath = path.join(agentDir, "mcp.json");
    this.config = {
      workspaceDir: defaultWorkspaceDir,
      thinkingLevel: "medium",
      permissionMode: "workspace_auto",
      computerUseEnabled: true,
      apiKeys: {},
      ollamaBaseUrl: "http://localhost:11434/v1",
      lmstudioBaseUrl: "http://localhost:1234/v1",
      customBaseUrl: "",
      customModels: [],
      mcpServers: [],
    };
  }

  async load(): Promise<StoredConfig> {
    await fs.mkdir(this.dataDir, { recursive: true });
    await fs.mkdir(this.agentDir, { recursive: true });
    try {
      const raw = await fs.readFile(this.configPath, "utf8");
      const parsed = JSON.parse(raw) as Partial<StoredConfig>;
      this.config = {
        ...this.config,
        ...parsed,
        apiKeys: { ...(parsed.apiKeys ?? {}) },
        customModels: Array.isArray(parsed.customModels) ? parsed.customModels : [],
        mcpServers: Array.isArray(parsed.mcpServers) ? parsed.mcpServers : [],
      };
    } catch {
      await this.save();
    }
    await this.syncMcpJson();
    return this.config;
  }

  get(): StoredConfig {
    return this.config;
  }

  async update(patch: Partial<StoredConfig>): Promise<StoredConfig> {
    this.config = {
      ...this.config,
      ...patch,
      apiKeys: patch.apiKeys ? { ...this.config.apiKeys, ...patch.apiKeys } : this.config.apiKeys,
    };
    await this.save();
    if (patch.mcpServers !== undefined) {
      await this.syncMcpJson();
    }
    return this.config;
  }

  async save(): Promise<void> {
    await fs.mkdir(this.dataDir, { recursive: true });
    await fs.writeFile(this.configPath, JSON.stringify(this.config, null, 2), "utf8");
  }

  async syncMcpJson(): Promise<void> {
    const mcpServers: Record<string, Record<string, unknown>> = {};
    for (const srv of this.config.mcpServers) {
      if (!srv.name.trim()) continue;
      const entry: Record<string, unknown> = {
        enabled: srv.enabled,
        exposure: "direct",
      };
      if (srv.command) {
        entry.command = srv.command;
        if (srv.args?.length) entry.args = srv.args;
        if (srv.env && Object.keys(srv.env).length > 0) entry.env = srv.env;
      } else if (srv.url) {
        entry.url = srv.url;
      }
      mcpServers[srv.name.trim()] = entry;
    }
    await fs.mkdir(path.dirname(this.mcpPath), { recursive: true });
    await fs.writeFile(this.mcpPath, JSON.stringify({ mcpServers }, null, 2), "utf8");
  }

  resolveCloudApiKey(provider: CloudProviderId): { key: string; source: "config" | "env" } | null {
    const saved = this.config.apiKeys[provider]?.trim();
    if (saved) return { key: saved, source: "config" };
    for (const envName of ENV_KEY_MAP[provider]) {
      const envVal = process.env[envName]?.trim();
      if (envVal) return { key: envVal, source: "env" };
    }
    return null;
  }

  buildProviderSettings(modelsCountByProvider: Record<string, number>): ProviderSettings {
    const cloudDefs: Array<{ id: CloudProviderId; label: string }> = [
      { id: "anthropic", label: "Anthropic (Claude)" },
      { id: "openai", label: "OpenAI (GPT)" },
      { id: "google", label: "Google Gemini" },
      { id: "openrouter", label: "OpenRouter" },
    ];

    const providers: ProviderStatusInfo[] = cloudDefs.map((def) => {
      const resolved = this.resolveCloudApiKey(def.id);
      return {
        id: def.id,
        label: def.label,
        kind: "cloud",
        configured: Boolean(resolved),
        source: resolved?.source,
        maskedKey: maskSecret(resolved?.key),
        modelsCount: modelsCountByProvider[def.id] ?? 0,
      };
    });

    const ollamaCount = modelsCountByProvider.ollama ?? 0;
    const lmstudioCount = modelsCountByProvider.lmstudio ?? 0;
    const customCount = modelsCountByProvider.custom ?? 0;

    providers.push(
      {
        id: "ollama",
        label: "Ollama (Local)",
        kind: "local",
        configured: ollamaCount > 0,
        source: "local",
        baseUrl: this.config.ollamaBaseUrl,
        modelsCount: ollamaCount,
      },
      {
        id: "lmstudio",
        label: "LM Studio (Local)",
        kind: "local",
        configured: lmstudioCount > 0,
        source: "local",
        baseUrl: this.config.lmstudioBaseUrl,
        modelsCount: lmstudioCount,
      },
      {
        id: "custom",
        label: "Endpoint OpenAI-Compatible",
        kind: "local",
        configured: Boolean(this.config.customBaseUrl.trim()) && customCount > 0,
        source: "config",
        baseUrl: this.config.customBaseUrl,
        maskedKey: maskSecret(this.config.apiKeys.custom),
        modelsCount: customCount,
      },
    );

    return {
      providers,
      ollamaBaseUrl: this.config.ollamaBaseUrl,
      lmstudioBaseUrl: this.config.lmstudioBaseUrl,
      customBaseUrl: this.config.customBaseUrl,
      customApiKeyConfigured: Boolean(this.config.apiKeys.custom?.trim()),
      customModels: this.config.customModels,
      mcpServers: this.config.mcpServers,
    };
  }
}
