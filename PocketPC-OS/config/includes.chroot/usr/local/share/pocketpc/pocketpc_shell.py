#!/usr/bin/python3
"""PocketPC OS first-boot desktop shell. Missing integrations are reported honestly."""
from __future__ import annotations
import os
import shutil
import subprocess
import tkinter as tk
from pathlib import Path
from tkinter import messagebox

BG, PANEL, ALT, LINE = "#0b1020", "#111b30", "#17243b", "#263854"
TEXT, MUTED, CYAN = "#edf3ff", "#9aacc8", "#75dce5"
PURPLE, GREEN, AMBER = "#a99bff", "#85dfb2", "#efc780"


class PocketPCShell(tk.Tk):
    def __init__(self):
        super().__init__()
        self.title("PocketPC OS")
        self.configure(bg=BG)
        self.geometry("1240x800")
        self.minsize(900, 620)
        self.build()
        self.after(800, self.refresh_status)
        # Signal readiness only after Tk has entered its event loop and had time
        # to draw the actual PocketPC desktop, not merely after LightDM starts.
        self.after(1800, self.signal_qemu_ready)

    def label(self, parent, text, size=10, color=TEXT, bold=False, **kwargs):
        justify = kwargs.pop("justify", tk.LEFT)
        return tk.Label(parent, text=text, bg=kwargs.pop("bg", parent.cget("bg")),
                        fg=color, font=("DejaVu Sans", size, "bold" if bold else "normal"),
                        anchor=kwargs.pop("anchor", "w"), justify=justify, **kwargs)

    def button(self, parent, text, command, primary=False):
        return tk.Button(parent, text=text, command=command,
                         bg="#34305c" if primary else ALT, fg=TEXT,
                         activebackground="#41406e", activeforeground="#ffffff",
                         relief=tk.FLAT, bd=0, highlightthickness=1,
                         highlightbackground=LINE, padx=14, pady=10, cursor="hand2",
                         font=("DejaVu Sans", 9, "bold"))

    def build(self):
        root = tk.Frame(self, bg=BG)
        root.pack(fill=tk.BOTH, expand=True)
        side = tk.Frame(root, bg="#0e1729", width=224, padx=18, pady=22)
        side.pack(side=tk.LEFT, fill=tk.Y)
        side.pack_propagate(False)
        self.label(side, "POCKETPC", 19, TEXT, True).pack(anchor="w")
        self.label(side, "AI OPERATING SYSTEM", 8, CYAN, True).pack(anchor="w", pady=(3, 28))
        for text, active in [("⌂   Overview", True), ("✳   AI Workspace", False),
                             ("▦   Applications", False), ("◈   Devices", False),
                             ("⚙   System", False)]:
            tk.Label(side, text=text, bg="#1d2a45" if active else "#0e1729",
                     fg=TEXT if active else MUTED, anchor="w", padx=12, pady=11,
                     font=("DejaVu Sans", 10, "bold" if active else "normal")
                     ).pack(fill=tk.X, pady=3)
        tk.Frame(side, bg="#0e1729").pack(fill=tk.BOTH, expand=True)
        self.label(side, "DEVELOPMENT PREVIEW", 8, AMBER, True).pack(anchor="w")
        self.label(side, "Live session · changes reset after reboot", 8, MUTED,
                   wraplength=185).pack(anchor="w", pady=(6, 0))

        body = tk.Frame(root, bg=BG, padx=28, pady=24)
        body.pack(side=tk.LEFT, fill=tk.BOTH, expand=True)
        top = tk.Frame(body, bg=BG)
        top.pack(fill=tk.X)
        head = tk.Frame(top, bg=BG)
        head.pack(side=tk.LEFT, fill=tk.X, expand=True)
        self.label(head, "YOUR AI-NATIVE DESKTOP", 9, CYAN, True).pack(anchor="w")
        self.label(head, "Welcome to PocketPC", 27, TEXT, True).pack(anchor="w", pady=(5, 0))
        self.label(head, "A new operating system, built around your workspace.",
                   10, MUTED).pack(anchor="w", pady=(5, 0))
        self.label(top, "●  LIVE PREVIEW", 9, GREEN, True).pack(side=tk.RIGHT, anchor="n")

        hero = tk.Frame(body, bg=PANEL, highlightthickness=1, highlightbackground=LINE,
                        padx=23, pady=21)
        hero.pack(fill=tk.X, pady=(23, 17))
        self.label(hero, "POCKETPC OS  /  FIRST BOOT", 9, PURPLE, True).pack(anchor="w")
        self.label(hero, "Your computer. Your AI workspace.", 21, TEXT, True).pack(
            anchor="w", pady=(8, 5))
        self.label(hero, "This image establishes the bootable desktop and system shell. "
                   "AI services and studio modules are connected in later milestones.",
                   10, MUTED, wraplength=850).pack(anchor="w")
        self.core_status = self.label(hero, "●  Checking system services…", 9, AMBER, True)
        self.core_status.pack(anchor="w", pady=(14, 0))

        self.label(body, "BUILT-IN WORKSPACES", 9, CYAN, True).pack(anchor="w", pady=(2, 0))
        self.label(body, "Open a PocketPC module", 17, TEXT, True).pack(anchor="w", pady=(4, 7))
        grid = tk.Frame(body, bg=BG)
        grid.pack(fill=tk.X)
        grid.grid_columnconfigure(0, weight=1, uniform="cards")
        grid.grid_columnconfigure(1, weight=1, uniform="cards")
        self.card(grid, 0, 0, "✳", "AI Studio", "Chat, models, tools, coding and project workspace.",
                  lambda: self.module("pocketpc-ai-studio", "AI Studio", "AI desktop integration milestone"), PURPLE)
        self.card(grid, 0, 1, "◉", "Social Media Studio", "Create and manage social content from one workspace.",
                  lambda: self.module("pocketpc-social-studio", "Social Media Studio", "built-in applications milestone"), CYAN)
        self.card(grid, 1, 0, "◈", "PocketPC Control", "Local device controls and paired Windows devices.",
                  lambda: self.module("pocketpc-control", "PocketPC Control", "companion integration milestone"), GREEN)
        self.card(grid, 1, 1, "⬡", "AgentShield", "Permission checks, approvals and action history.",
                  lambda: self.module("pocketpc-agent-center", "AgentShield", "agent-kernel milestone"), AMBER)

        lower = tk.Frame(body, bg=BG)
        lower.pack(fill=tk.BOTH, expand=True, pady=(18, 0))
        status = tk.Frame(lower, bg=PANEL, highlightthickness=1, highlightbackground=LINE,
                          padx=17, pady=14)
        status.pack(side=tk.LEFT, fill=tk.BOTH, expand=True, padx=(0, 8))
        tools = tk.Frame(lower, bg=PANEL, highlightthickness=1, highlightbackground=LINE,
                         padx=17, pady=14)
        tools.pack(side=tk.LEFT, fill=tk.BOTH, expand=True, padx=(8, 0))
        self.label(status, "SYSTEM STATUS", 9, CYAN, True).pack(anchor="w")
        self.system_details = self.label(status, "Loading system details…", 9, MUTED)
        self.system_details.pack(anchor="w", pady=(9, 0))
        self.label(tools, "SYSTEM TOOLS", 9, CYAN, True).pack(anchor="w")
        row = tk.Frame(tools, bg=PANEL)
        row.pack(anchor="w", pady=(11, 0))
        self.button(row, "Files", lambda: self.launch("pcmanfm", "File manager")).pack(side=tk.LEFT, padx=(0, 6))
        self.button(row, "Terminal", lambda: self.launch("x-terminal-emulator", "Terminal")).pack(side=tk.LEFT, padx=6)
        self.button(row, "Network", lambda: self.launch("nm-connection-editor", "Network settings")).pack(side=tk.LEFT, padx=6)
        self.label(tools, "Human desktop utilities only. AI agents do not receive terminal access.",
                   8, MUTED, wraplength=420).pack(anchor="w", pady=(11, 0))

    def signal_qemu_ready(self):
        """Tell the headless QEMU smoke test that the real Tk desktop is running."""
        try:
            command_line = Path("/proc/cmdline").read_text(encoding="utf-8")
            if "console=ttyS0" not in command_line:
                return
            fd = os.open("/dev/ttyS0", os.O_WRONLY | os.O_NOCTTY | os.O_NONBLOCK)
            try:
                os.write(fd, b"POCKETPC_DESKTOP_READY\\n")
            finally:
                os.close(fd)
        except (OSError, UnicodeError):
            # A missing serial device is normal on physical machines.
            pass

    def card(self, parent, row, col, icon, title, description, command, accent):
        card = tk.Frame(parent, bg=PANEL, highlightthickness=1, highlightbackground=LINE,
                        padx=16, pady=13)
        card.grid(row=row, column=col, sticky="nsew",
                  padx=(0, 7) if col == 0 else (7, 0),
                  pady=(0, 7) if row == 0 else (7, 0))
        self.label(card, icon, 18, accent, True).pack(anchor="w")
        self.label(card, title, 12, TEXT, True).pack(anchor="w", pady=(5, 2))
        self.label(card, description, 9, MUTED, wraplength=360).pack(anchor="w", pady=(0, 9))
        self.button(card, "Open workspace  ↗", command, True).pack(anchor="w")

    def launch(self, executable, title):
        path = shutil.which(executable)
        if not path:
            messagebox.showwarning("Not installed", f"{title} is not installed in this image.")
            return
        try:
            subprocess.Popen([path], close_fds=True, start_new_session=True)
        except OSError as exc:
            messagebox.showerror("Could not open application", str(exc))

    def module(self, executable, title, milestone):
        if shutil.which(executable):
            self.launch(executable, title)
        else:
            messagebox.showinfo(f"{title} — integration pending",
                f"{title} is part of the PocketPC OS plan, but its runtime is not included "
                f"in this first ISO. It will be integrated in the {milestone}.")

    def refresh_status(self):
        release, hostname = "Debian GNU/Linux", os.uname().nodename
        try:
            for line in Path("/etc/os-release").read_text(encoding="utf-8").splitlines():
                if line.startswith("PRETTY_NAME="):
                    release = line.split("=", 1)[1].strip().strip('"')
                    break
        except OSError:
            pass
        ai_ready = shutil.which("pocketpc-ai-core") is not None
        network_ready = shutil.which("nmcli") is not None
        self.core_status.config(
            text="●  AI core detected" if ai_ready else "●  Desktop ready · AI core integration pending",
            fg=GREEN if ai_ready else AMBER)
        self.system_details.config(text=f"Hostname: {hostname}\\nBase: {release}\\n"
            f"AI system core: {'installed' if ai_ready else 'not installed in this preview'}\\n"
            f"Network: {'NetworkManager available' if network_ready else 'network tools missing'}\\n"
            "Session: live (runtime changes are temporary)")
        self.after(10000, self.refresh_status)


if __name__ == "__main__":
    PocketPCShell().mainloop()
