import crypto from "node:crypto";
import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import type { ComputerActionRecord, Point2D } from "../../shared/protocol.js";
import type { WindowsComputerDriver } from "../computer-use/windows-driver.js";
import type { HarnessBridge } from "./shared-state.js";

function delayWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error("Operação cancelada."));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error("Operação cancelada."));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

async function trackedAction<T>(
  bridge: HarnessBridge,
  tool: string,
  summary: string,
  params: Record<string, unknown>,
  fn: () => Promise<{ result: T; targetPoint?: Point2D }>,
): Promise<T> {
  const id = crypto.randomUUID();
  const startedAt = Date.now();
  const base: ComputerActionRecord = {
    id,
    timestamp: startedAt,
    tool,
    summary,
    params,
    status: "running",
    durationMs: 0,
  };
  bridge.recordCuaAction(base);

  try {
    const { result, targetPoint } = await fn();
    bridge.recordCuaAction({
      ...base,
      status: "success",
      durationMs: Date.now() - startedAt,
      targetPoint,
    });
    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const blocked = message.includes("Kill Switch");
    bridge.recordCuaAction({
      ...base,
      status: blocked ? "blocked" : "error",
      durationMs: Date.now() - startedAt,
      error: message,
    });
    throw err;
  }
}

export function createComputerUseExtension(
  bridge: HarnessBridge,
  driver: WindowsComputerDriver,
): ExtensionFactory {
  return (pi) => {
    pi.registerTool({
      name: "pc_screenshot",
      label: "Captura de Tela & UIA (Windows)",
      description:
        "Captura a tela do Windows e extrai os elementos interativos visíveis via UI Automation com etiquetas Set-of-Marks (#1, #2, ...). Use sempre antes de clicar ou digitar em interfaces.",
      promptSnippet:
        "Capture the Windows desktop screenshot and inspect interactive UI Automation elements labeled #1..#N (Set-of-Marks)",
      promptGuidelines: [
        "Always call pc_screenshot before pc_click, pc_type, or pc_drag so you have fresh Set-of-Marks element IDs (#1..#N) and screen coordinates.",
        "Prefer targeting elementId from pc_screenshot over raw pixel coordinates whenever the element appears in the UIA table.",
      ],
      parameters: Type.Object({
        includeUiTree: Type.Optional(
          Type.Boolean({ description: "Se true (padrão), coleta árvore UI Automation com etiquetas #1..#N." }),
        ),
        maxElements: Type.Optional(
          Type.Number({ description: "Máximo de elementos UIA coletados (padrão 45)." }),
        ),
        windowTitle: Type.Optional(
          Type.String({ description: "Opcional: focar janela cujo título contenha este texto antes da captura." }),
        ),
      }),
      async execute(_toolCallId, params, signal) {
        if (signal?.aborted) throw new Error("Captura cancelada.");
        const snap = await trackedAction(
          bridge,
          "pc_screenshot",
          params.windowTitle
            ? `Capturar tela focando "${params.windowTitle}"`
            : "Capturar tela e árvore UIA",
          params as Record<string, unknown>,
          async () => {
            const s = await driver.screenshot({
              includeUiTree: params.includeUiTree ?? true,
              maxElements: params.maxElements ?? 45,
              maxWidth: 1280,
              windowTitle: params.windowTitle,
            });
            bridge.setLatestSnapshot(s);
            return { result: s };
          },
        );

        const lines: string[] = [
          `Tela: ${snap.screenWidth}x${snap.screenHeight} (preview ${snap.width}x${snap.height})`,
          `Janela ativa: ${snap.activeWindow || "(desconhecida)"}`,
        ];

        if (snap.desktopUnavailable) {
          lines.push(`AVISO: ${snap.warning || "Desktop gráfico indisponível nesta sessão."}`);
        }

        if (snap.elements.length > 0) {
          lines.push("", "Elementos interativos (Set-of-Marks):");
          for (const el of snap.elements) {
            const label = el.name || el.automationId || "(sem rótulo)";
            const valPart = el.value ? ` val="${el.value}"` : "";
            const disabledPart = el.isEnabled ? "" : " [DESABILITADO]";
            lines.push(
              `${el.tag} [${el.controlType}] "${label}" @ (${el.center.x}, ${el.center.y}) ${el.bounds.width}x${el.bounds.height}${valPart}${disabledPart}`,
            );
          }
        } else {
          lines.push("", "Nenhum elemento UI Automation interativo detectado.");
        }

        return {
          content: [
            { type: "text", text: lines.join("\n") },
            { type: "image", data: snap.annotatedBase64, mimeType: "image/jpeg" },
          ],
          details: {
            timestamp: snap.timestamp,
            activeWindow: snap.activeWindow,
            elementCount: snap.elements.length,
            desktopUnavailable: Boolean(snap.desktopUnavailable),
          },
        };
      },
    });

    pi.registerTool({
      name: "pc_list_windows",
      label: "Listar Janelas do Windows",
      description: "Lista todas as janelas visíveis no Windows com título, processo, PID, dimensões e estado de foco.",
      promptSnippet: "List open visible desktop windows with handle, title, process, and bounds",
      parameters: Type.Object({}),
      async execute() {
        const windows = await trackedAction(
          bridge,
          "pc_list_windows",
          "Listar janelas abertas",
          {},
          async () => {
            const list = await driver.listWindows();
            bridge.setWindows(list);
            return { result: list };
          },
        );

        if (windows.length === 0) {
          return {
            content: [{ type: "text", text: "Nenhuma janela visível encontrada na sessão desktop atual." }],
            details: { count: 0 },
          };
        }

        const formatted = windows
          .map(
            (w) =>
              `${w.isForeground ? "[ATIVA] " : ""}${w.handle} | ${w.processName} (PID ${w.pid}) | "${w.title}" | ${w.bounds.width}x${w.bounds.height} @ (${w.bounds.x},${w.bounds.y})${w.isMinimized ? " [MINIMIZADA]" : ""}`,
          )
          .join("\n");

        return {
          content: [{ type: "text", text: formatted }],
          details: { count: windows.length },
        };
      },
    });

    pi.registerTool({
      name: "pc_focus_window",
      label: "Focar Janela",
      description: "Restaura (se minimizada) e traz uma janela para primeiro plano pelo handle ou trecho do título.",
      promptSnippet: "Focus or restore a Windows window by title substring or handle",
      parameters: Type.Object({
        titleContains: Type.Optional(Type.String({ description: "Trecho do título ou nome do processo." })),
        handle: Type.Optional(Type.String({ description: "Handle hexadecimal retornado por pc_list_windows." })),
        maximize: Type.Optional(Type.Boolean({ description: "Se true, maximiza a janela após focar." })),
      }),
      async execute(_toolCallId, params) {
        const res = await trackedAction(
          bridge,
          "pc_focus_window",
          `Focar janela ${params.titleContains || params.handle || ""}`,
          params as Record<string, unknown>,
          async () => {
            const r = await driver.focusWindow(params);
            return { result: r };
          },
        );
        return {
          content: [
            {
              type: "text",
              text: `Janela focada: "${res.title}" (${res.processName}, handle ${res.handle}).`,
            },
          ],
          details: res,
        };
      },
    });

    pi.registerTool({
      name: "pc_click",
      label: "Clicar na Tela",
      description:
        "Executa clique do mouse no Windows usando um elementId (#1..#N de pc_screenshot) ou coordenadas físicas (x, y).",
      promptSnippet: "Click a UI element by Set-of-Marks elementId or screen coordinates (x, y)",
      parameters: Type.Object({
        elementId: Type.Optional(Type.Number({ description: "Número do elemento #N obtido no último pc_screenshot." })),
        x: Type.Optional(Type.Number({ description: "Coordenada X física na tela." })),
        y: Type.Optional(Type.Number({ description: "Coordenada Y física na tela." })),
        button: Type.Optional(
          Type.Union([
            Type.Literal("left"),
            Type.Literal("right"),
            Type.Literal("double"),
            Type.Literal("middle"),
          ]),
        ),
      }),
      async execute(_toolCallId, params) {
        const res = await trackedAction(
          bridge,
          "pc_click",
          params.elementId
            ? `Clique ${params.button ?? "left"} no elemento #${params.elementId}`
            : `Clique ${params.button ?? "left"} em (${params.x}, ${params.y})`,
          params as Record<string, unknown>,
          async () => {
            const r = await driver.click(params);
            return { result: r, targetPoint: { x: r.x, y: r.y } };
          },
        );
        return {
          content: [
            {
              type: "text",
              text: `Clique "${res.button}" executado em (${res.x}, ${res.y})${res.element ? ` — ${res.element.tag} [${res.element.controlType}] "${res.element.name}"` : ""}.`,
            },
          ],
          details: res,
        };
      },
    });

    pi.registerTool({
      name: "pc_type",
      label: "Digitar Texto",
      description:
        "Digita texto Unicode completo (incluindo acentos pt-BR) no campo focado ou após clicar em elementId / (x, y).",
      promptSnippet: "Type Unicode text into the active input or a target elementId / coordinates",
      parameters: Type.Object({
        text: Type.String({ description: "Texto a digitar." }),
        pressEnter: Type.Optional(Type.Boolean({ description: "Pressionar Enter ao final." })),
        elementId: Type.Optional(Type.Number({ description: "Opcional: clicar no elemento #N antes de digitar." })),
        x: Type.Optional(Type.Number({ description: "Opcional: clicar em X antes de digitar." })),
        y: Type.Optional(Type.Number({ description: "Opcional: clicar em Y antes de digitar." })),
      }),
      async execute(_toolCallId, params) {
        const preview = params.text.length > 40 ? `${params.text.slice(0, 40)}...` : params.text;
        const res = await trackedAction(
          bridge,
          "pc_type",
          `Digitar "${preview}"${params.pressEnter ? " + Enter" : ""}`,
          { ...params, textLength: params.text.length },
          async () => {
            const r = await driver.typeText(params);
            return { result: r, targetPoint: r.targetPoint };
          },
        );
        return {
          content: [
            {
              type: "text",
              text: `Digitados ${res.length} caracteres${params.pressEnter ? " e pressionado Enter" : ""}.`,
            },
          ],
          details: res,
        };
      },
    });

    pi.registerTool({
      name: "pc_hotkey",
      label: "Atalho de Teclado",
      description:
        'Envia combinação de teclas no Windows (ex.: ["ctrl", "c"], ["alt", "tab"], ["win", "r"], ["ctrl", "shift", "s"]).',
      promptSnippet: "Send a keyboard shortcut combination such as ctrl+c, alt+tab, or win+r",
      parameters: Type.Object({
        keys: Type.Array(Type.String(), { minItems: 1, description: "Lista de teclas na combinação." }),
      }),
      async execute(_toolCallId, params) {
        const res = await trackedAction(
          bridge,
          "pc_hotkey",
          `Atalho ${params.keys.join("+")}`,
          params as Record<string, unknown>,
          async () => ({ result: await driver.hotkey(params.keys) }),
        );
        return {
          content: [{ type: "text", text: `Atalho enviado: ${res.keys.join(" + ")}` }],
          details: res,
        };
      },
    });

    pi.registerTool({
      name: "pc_scroll",
      label: "Rolar Tela",
      description: "Executa rolagem do mouse para cima ou para baixo na posição atual ou sobre um elemento.",
      promptSnippet: "Scroll up or down at optional elementId or coordinates",
      parameters: Type.Object({
        direction: Type.Union([Type.Literal("up"), Type.Literal("down")]),
        amount: Type.Optional(Type.Number({ description: "Quantidade de cliques da roda (padrão 3)." })),
        elementId: Type.Optional(Type.Number()),
        x: Type.Optional(Type.Number()),
        y: Type.Optional(Type.Number()),
      }),
      async execute(_toolCallId, params) {
        const res = await trackedAction(
          bridge,
          "pc_scroll",
          `Rolar ${params.direction} (${params.amount ?? 3}x)`,
          params as Record<string, unknown>,
          async () => {
            const r = await driver.scroll(params);
            return { result: r, targetPoint: r.targetPoint };
          },
        );
        return {
          content: [{ type: "text", text: `Rolagem ${params.direction} executada (delta=${res.delta}).` }],
          details: res,
        };
      },
    });

    pi.registerTool({
      name: "pc_drag",
      label: "Arrastar Mouse",
      description: "Arrasta o mouse da origem até o destino usando elementId ou coordenadas.",
      promptSnippet: "Drag the mouse from source elementId/coordinates to destination",
      parameters: Type.Object({
        fromElementId: Type.Optional(Type.Number()),
        fromX: Type.Optional(Type.Number()),
        fromY: Type.Optional(Type.Number()),
        toElementId: Type.Optional(Type.Number()),
        toX: Type.Optional(Type.Number()),
        toY: Type.Optional(Type.Number()),
        steps: Type.Optional(Type.Number()),
      }),
      async execute(_toolCallId, params) {
        const res = await trackedAction(
          bridge,
          "pc_drag",
          "Arrastar elemento na tela",
          params as Record<string, unknown>,
          async () => {
            const r = await driver.drag(params);
            return { result: r, targetPoint: r.to };
          },
        );
        return {
          content: [
            {
              type: "text",
              text: `Arraste concluído de (${res.from.x}, ${res.from.y}) para (${res.to.x}, ${res.to.y}).`,
            },
          ],
          details: res,
        };
      },
    });

    pi.registerTool({
      name: "pc_launch_app",
      label: "Abrir Aplicativo ou URL",
      description: "Inicia um aplicativo do Windows, arquivo ou URL usando Start-Process.",
      promptSnippet: "Launch a Windows application, file, or URL",
      parameters: Type.Object({
        target: Type.String({ description: "Executável, caminho ou URL (ex.: notepad.exe, calc.exe)." }),
        args: Type.Optional(Type.String({ description: "Argumentos opcionais." })),
      }),
      async execute(_toolCallId, params) {
        const res = await trackedAction(
          bridge,
          "pc_launch_app",
          `Abrir ${params.target}`,
          params as Record<string, unknown>,
          async () => ({ result: await driver.launchApp(params.target, params.args) }),
        );
        return {
          content: [
            {
              type: "text",
              text: `Aplicativo iniciado: "${res.target}"${res.pid ? ` (PID ${res.pid})` : ""}.`,
            },
          ],
          details: res,
        };
      },
    });

    pi.registerTool({
      name: "pc_wait",
      label: "Aguardar UI",
      description: "Aguarda um intervalo em milissegundos (100 a 15000ms) para animações ou carregamento de janelas.",
      promptSnippet: "Wait a short duration (100-15000ms) for UI transitions or app startup",
      parameters: Type.Object({
        ms: Type.Number({ minimum: 100, maximum: 15000, description: "Tempo em ms." }),
      }),
      async execute(_toolCallId, params, signal) {
        const clamped = Math.max(100, Math.min(15000, Math.round(params.ms)));
        await trackedAction(
          bridge,
          "pc_wait",
          `Aguardar ${clamped}ms`,
          { ms: clamped },
          async () => {
            await delayWithSignal(clamped, signal);
            return { result: { waitedMs: clamped } };
          },
        );
        return {
          content: [{ type: "text", text: `Aguardou ${clamped}ms.` }],
          details: { waitedMs: clamped },
        };
      },
    });
  };
}
