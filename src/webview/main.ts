import "@xterm/xterm/css/xterm.css";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";

declare function acquireVsCodeApi(): {
  postMessage: (message: unknown) => void;
};

const vscode = acquireVsCodeApi();

type HostMessage =
  | { type: "terminalOutput"; data: string }
  | { type: "terminalExited" }
  | { type: "terminalStartupError"; message: string }
  | { type: "focusTerminal" }
  | { type: "viewVisible" }
  | { type: "pasteText"; text: string };

const terminal = new Terminal({
  cursorBlink: true,
  fontSize: 13,
  fontFamily: "Consolas, 'Courier New', monospace",
  scrollback: 10000,
  allowProposedApi: false,
  convertEol: false,
  theme: {
    background: "#00000000"
  }
});

const fitAddon = new FitAddon();
terminal.loadAddon(fitAddon);

function init(): void {
  const container = document.getElementById("terminal-container");
  if (!container) {
    return;
  }

  terminal.open(container);

  const fit = () => {
    fitAddon.fit();
    vscode.postMessage({
      type: "terminalResize",
      cols: terminal.cols,
      rows: terminal.rows
    });
  };

  const resizeObserver = new ResizeObserver(() => {
    fit();
  });
  resizeObserver.observe(container);

  requestAnimationFrame(() => {
    fit();
  });

  terminal.onData((data) => {
    vscode.postMessage({ type: "terminalInput", data });
  });

  window.addEventListener("message", (event: MessageEvent<HostMessage>) => {
    const msg = event.data;
    switch (msg.type) {
      case "terminalOutput": {
        terminal.write(msg.data);
        return;
      }
      case "terminalExited": {
        terminal.write("\r\n\x1b[31m[Gemini exited]\x1b[0m\r\n");
        return;
      }
      case "terminalStartupError": {
        terminal.write(`\r\n\x1b[31m[Gemini failed to start]\x1b[0m ${msg.message}\r\n`);
        return;
      }
      case "focusTerminal": {
        terminal.focus();
        return;
      }
      case "viewVisible": {
        setTimeout(() => {
          fit();
          terminal.focus();
        }, 20);
        return;
      }
      case "pasteText": {
        terminal.paste(msg.text);
        return;
      }
    }
  });

  vscode.postMessage({ type: "ready" });
  terminal.focus();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
