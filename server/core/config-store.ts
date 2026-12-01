import fs from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import type {
  LocalModelDefinition,
  McpServerSetting,
  PermissionMode,
  ProviderSettings,
  ProviderStatusInfo,
  ThinkingLevel,
} from "../../shared/protocol.js";

export type CloudProviderId = "anthropic" | "openai" | "google" | "openrouter";

import { defaultAppearance, validAppearance, type Appearance } from "../../shared/appearance.js";

export interface StoredConfig {
  appearance: Appearance;
  workspaceDir: string;
  activeProvider?: string;
  activeModelId?: string;
  executorModel?: string | null;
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

function normalizeMcpServers(list: unknown): McpServerSetting[] {
  if (!Array.isArray(list)) return [];
  return list
    .filter((item): item is McpServerSetting => Boolean(item && typeof item === "object" && typeof (item as McpServerSetting).name === "string"))
    .map((srv) => ({
      ...srv,
      exposure: srv.exposure === "direct" ? "direct" : "deferred",
    }));
}

// DPAPI binds encrypted credentials to the current Windows account.
async function transformSecrets(value: string, decrypt: boolean): Promise<string> {
  if (process.platform !== "win32") throw new Error("O armazenamento de credenciais requer Windows DPAPI.");
  const script = `$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$inputText = [Console]::In.ReadToEnd()
if ($env:ANAMNESIS_DECRYPT -eq '1') {
  $bytes = [System.Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($inputText), $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
  [Console]::Out.Write([Convert]::ToBase64String($bytes))
} else {
  $bytes = [Convert]::FromBase64String($inputText)
  $protected = [System.Security.Cryptography.ProtectedData]::Protect($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
  [Console]::Out.Write([Convert]::ToBase64String($protected))
}`;
  return new Promise((resolve, reject) => {
    const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
      windowsHide: true, env: { ...process.env, ANAMNESIS_DECRYPT: decrypt ? "1" : "0" },
    });
    let output = "", error = "";
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => { output += chunk; });
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => { error += chunk; });
    child.on("error", reject);
    child.on("close", (code) => code === 0 ? resolve(output.trim()) : reject(new Error(`Falha no DPAPI: ${error}`)));
    child.stdin.end(value);
  });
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
      appearance: defaultAppearance,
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
    let raw: string;
    try {
      raw = await fs.readFile(this.configPath, "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
      await this.save();
      await this.syncMcpJson();
      return this.config;
    }
    const parsed = JSON.parse(raw) as Partial<StoredConfig> & { protectedApiKeys?: string };
    let keys = parsed.apiKeys ?? {};
    if (parsed.protectedApiKeys) {
      const plaintext = await transformSecrets(parsed.protectedApiKeys, true);
      keys = JSON.parse(Buffer.from(plaintext, "base64").toString("utf8"));
    }
    this.config = {
      ...this.config,
      ...parsed,
      appearance: validAppearance(parsed.appearance) ? parsed.appearance : defaultAppearance,
      apiKeys: { ...keys },
      customModels: Array.isArray(parsed.customModels) ? parsed.customModels : [],
      mcpServers: normalizeMcpServers(parsed.mcpServers),
    };
    delete (this.config as StoredConfig & { protectedApiKeys?: string }).protectedApiKeys;
    if (parsed.apiKeys && Object.keys(parsed.apiKeys).length) await this.save();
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
      apiKeys: patch.apiKeys ? { ...patch.apiKeys } : this.config.apiKeys,
      mcpServers: patch.mcpServers !== undefined ? normalizeMcpServers(patch.mcpServers) : this.config.mcpServers,
    };
    await this.save();
    if (patch.mcpServers !== undefined) {
      await this.syncMcpJson();
    }
    return this.config;
  }

  async save(): Promise<void> {
    await fs.mkdir(this.dataDir, { recursive: true });
    const { apiKeys, ...settings } = this.config;
    const protectedApiKeys = Object.keys(apiKeys).length
      ? await transformSecrets(Buffer.from(JSON.stringify(apiKeys), "utf8").toString("base64"), false)
      : undefined;
    const tempPath = `${this.configPath}.tmp`;
    await fs.writeFile(tempPath, JSON.stringify({ ...settings, protectedApiKeys }, null, 2), "utf8");
    await fs.rename(tempPath, this.configPath);
  }

  async syncMcpJson(): Promise<void> {
    const mcpServers: Record<string, Record<string, unknown>> = {};
    for (const srv of this.config.mcpServers) {
      if (!srv.name.trim()) continue;
      const entry: Record<string, unknown> = {
        enabled: srv.enabled,
        exposure: srv.exposure === "direct" ? "direct" : "deferred",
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
      appearance: this.config.appearance,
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
