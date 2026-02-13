import * as vscode from "vscode";
import { GeminiTuiProvider } from "./providers/GeminiTuiProvider";
import { TerminalManager } from "./terminals/TerminalManager";

let provider: GeminiTuiProvider | undefined;
let terminalManager: TerminalManager | undefined;

export function activate(context: vscode.ExtensionContext): void {
  terminalManager = new TerminalManager();
  provider = new GeminiTuiProvider(context, terminalManager);

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(GeminiTuiProvider.viewType, provider, {
      webviewOptions: {
        retainContextWhenHidden: true
      }
    }),
    vscode.commands.registerCommand("gemini.openCli", async () => {
      await provider?.focus();
      await provider?.startGemini();
    }),
    vscode.commands.registerCommand("gemini.restartCli", () => {
      provider?.restartGemini();
    }),
    vscode.commands.registerCommand("gemini.paste", async () => {
      const text = await vscode.env.clipboard.readText();
      if (text) {
        provider?.pasteText(text);
      }
    }),
    provider,
    terminalManager
  );
}

export function deactivate(): void {
  provider?.dispose();
  terminalManager?.dispose();
  provider = undefined;
  terminalManager = undefined;
}
