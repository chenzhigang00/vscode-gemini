import * as os from "os";
import * as path from "path";
import * as vscode from "vscode";
import * as pty from "node-pty";

export interface PtyDataEvent {
  id: string;
  data: string;
}

export interface PtyErrorEvent {
  id: string;
  message: string;
}

export class TerminalManager implements vscode.Disposable {
  private readonly terminals = new Map<string, pty.IPty>();
  private readonly onDataEmitter = new vscode.EventEmitter<PtyDataEvent>();
  private readonly onExitEmitter = new vscode.EventEmitter<string>();
  private readonly onErrorEmitter = new vscode.EventEmitter<PtyErrorEvent>();

  readonly onData = this.onDataEmitter.event;
  readonly onExit = this.onExitEmitter.event;
  readonly onError = this.onErrorEmitter.event;

  createTerminal(id: string, command: string): void {
    if (this.terminals.has(id)) {
      this.killTerminal(id);
    }

    const cwd = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? os.homedir();
    const env = this.getLaunchEnv();
    const { shell, args } = this.getLaunchConfig(command);

    try {
      const proc = pty.spawn(shell, args, {
        name: "xterm-256color",
        cols: 80,
        rows: 24,
        cwd,
        env,
        handleFlowControl: false
      });

      proc.onData((data) => {
        this.onDataEmitter.fire({ id, data });
      });

      proc.onExit(() => {
        this.onExitEmitter.fire(id);
        this.terminals.delete(id);
      });

      this.terminals.set(id, proc);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.onErrorEmitter.fire({
        id,
        message: `Failed to start shell '${shell}' for '${command}': ${message}`
      });
      this.onExitEmitter.fire(id);
    }
  }

  writeToTerminal(id: string, data: string): void {
    const proc = this.terminals.get(id);
    if (!proc) {
      return;
    }
    proc.write(data);
  }

  resizeTerminal(id: string, cols: number, rows: number): void {
    const proc = this.terminals.get(id);
    if (!proc) {
      return;
    }
    proc.resize(cols, rows);
  }

  killTerminal(id: string): void {
    const proc = this.terminals.get(id);
    if (!proc) {
      return;
    }
    proc.kill();
    this.terminals.delete(id);
  }

  dispose(): void {
    for (const id of this.terminals.keys()) {
      this.killTerminal(id);
    }
    this.onDataEmitter.dispose();
    this.onExitEmitter.dispose();
    this.onErrorEmitter.dispose();
  }

  private getLaunchEnv(): { [key: string]: string } {
    const config = vscode.workspace.getConfiguration("geminiSidebar");
    const extraEnv = config.get<Record<string, string>>("extraEnv", {});

    return {
      ...(process.env as { [key: string]: string }),
      ...(extraEnv ?? {}),
      TERM: "xterm-256color",
      COLORTERM: "truecolor"
    };
  }

  private getLaunchConfig(command: string): { shell: string; args: string[] } {
    const config = vscode.workspace.getConfiguration("geminiSidebar");
    const overrideShell = config.get<string>("shellPath", "").trim();
    const overrideArgs = config.get<string[]>("shellArgs", []);

    const shell = overrideShell || vscode.env.shell || this.getDefaultShell();

    if (overrideArgs.length > 0) {
      return { shell, args: [...overrideArgs, command] };
    }

    const shellName = path.basename(shell).toLowerCase();
    if (process.platform === "win32") {
      if (shellName === "cmd.exe" || shellName === "cmd") {
        return { shell, args: ["/d", "/s", "/c", command] };
      }
      if (shellName.includes("powershell") || shellName.includes("pwsh")) {
        return { shell, args: ["-NoLogo", "-NoProfile", "-Command", command] };
      }
      return { shell, args: ["-c", command] };
    }

    return { shell, args: ["-lc", command] };
  }

  private getDefaultShell(): string {
    if (process.platform === "win32") {
      return process.env.COMSPEC || "cmd.exe";
    }

    const candidates = [
      process.env.SHELL,
      "/bin/bash",
      "/usr/bin/bash",
      "/bin/zsh",
      "/usr/bin/zsh",
      "/bin/sh",
      "/usr/bin/sh"
    ];

    for (const candidate of candidates) {
      if (candidate && candidate.trim()) {
        return candidate;
      }
    }

    return "/bin/sh";
  }
}
