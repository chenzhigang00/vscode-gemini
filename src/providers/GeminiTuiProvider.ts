import * as vscode from "vscode";
import { TerminalManager } from "../terminals/TerminalManager";

type WebviewToHostMessage =
  | { type: "ready" }
  | { type: "terminalInput"; data: string }
  | { type: "terminalResize"; cols: number; rows: number };

const TERMINAL_ID = "gemini-main";

export class GeminiTuiProvider implements vscode.WebviewViewProvider, vscode.Disposable {
  public static readonly viewType = "geminiView";

  private view: vscode.WebviewView | undefined;
  private started = false;
  private readonly disposables: vscode.Disposable[] = [];
  private readonly viewDisposables: vscode.Disposable[] = [];

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly terminalManager: TerminalManager
  ) {
    this.disposables.push(
      this.terminalManager.onData((event) => {
        if (event.id !== TERMINAL_ID) {
          return;
        }
        void this.view?.webview.postMessage({
          type: "terminalOutput",
          data: event.data
        });
      }),
      this.terminalManager.onExit((id) => {
        if (id !== TERMINAL_ID) {
          return;
        }
        this.started = false;
        void this.view?.webview.postMessage({ type: "terminalExited" });
      }),
      this.terminalManager.onError((event) => {
        if (event.id !== TERMINAL_ID) {
          return;
        }
        this.started = false;
        void this.view?.webview.postMessage({
          type: "terminalStartupError",
          message: event.message
        });
      })
    );
  }

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.disposeViewBindings();
    this.view = webviewView;
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [this.context.extensionUri]
    };

    webviewView.webview.html = this.getHtmlForWebview(webviewView.webview);

    this.viewDisposables.push(
      webviewView.webview.onDidReceiveMessage((message: WebviewToHostMessage) => {
        this.handleMessage(message);
      }),
      webviewView.onDidChangeVisibility(() => {
        if (webviewView.visible) {
          if (getAutoStartOnOpen()) {
            void this.startGemini();
          }
          void webviewView.webview.postMessage({ type: "viewVisible" });
        }
      }),
      webviewView.onDidDispose(() => {
        this.view = undefined;
        this.disposeViewBindings();
      })
    );
  }

  async focus(): Promise<void> {
    await vscode.commands.executeCommand(`${GeminiTuiProvider.viewType}.focus`);
    void this.view?.webview.postMessage({ type: "focusTerminal" });
  }

  async startGemini(): Promise<void> {
    if (this.started) {
      return;
    }

    const command = getGeminiCommand();
    this.terminalManager.createTerminal(TERMINAL_ID, command);
    this.started = true;
  }

  restartGemini(): void {
    this.terminalManager.killTerminal(TERMINAL_ID);
    this.started = false;
    void this.startGemini();
  }

  pasteText(text: string): void {
    void this.view?.webview.postMessage({ type: "pasteText", text });
  }

  dispose(): void {
    this.terminalManager.killTerminal(TERMINAL_ID);
    this.disposeViewBindings();
    for (const disposable of this.disposables) {
      disposable.dispose();
    }
    this.disposables.length = 0;
  }

  private handleMessage(message: WebviewToHostMessage): void {
    switch (message.type) {
      case "ready": {
        if (!this.started && getAutoStartOnOpen()) {
          void this.startGemini();
        }
        return;
      }
      case "terminalInput": {
        this.terminalManager.writeToTerminal(TERMINAL_ID, message.data);
        return;
      }
      case "terminalResize": {
        this.terminalManager.resizeTerminal(TERMINAL_ID, message.cols, message.rows);
        return;
      }
    }
  }

  private getHtmlForWebview(webview: vscode.Webview): string {
    const scriptUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.context.extensionUri, "dist", "webview.js")
    );
    const nonce = getNonce();

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Gemini CLI</title>
  <style>
    html, body, #terminal-container {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: var(--vscode-sideBar-background);
    }
    .xterm-viewport::-webkit-scrollbar {
      width: 10px;
    }
  </style>
</head>
<body>
  <div id="terminal-container"></div>
  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
  }

  private disposeViewBindings(): void {
    for (const disposable of this.viewDisposables) {
      disposable.dispose();
    }
    this.viewDisposables.length = 0;
  }
}

function getGeminiCommand(): string {
  const config = vscode.workspace.getConfiguration("geminiSidebar");
  return config.get<string>("command", "gemini");
}

function getAutoStartOnOpen(): boolean {
  const config = vscode.workspace.getConfiguration("geminiSidebar");
  return config.get<boolean>("autoStartOnOpen", true);
}

function getNonce(): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let nonce = "";
  for (let i = 0; i < 32; i++) {
    nonce += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return nonce;
}
