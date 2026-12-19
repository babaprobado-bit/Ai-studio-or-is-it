#!/usr/bin/python3
"""PocketPC OS desktop shell with a loopback-connected AI Studio."""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import threading
import tkinter as tk
from pathlib import Path
from tkinter import messagebox, scrolledtext, ttk
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

BG, PANEL, ALT, LINE = "#0b1020", "#111b30", "#17243b", "#263854"
TEXT, MUTED, CYAN = "#edf3ff", "#9aacc8", "#75dce5"
PURPLE, GREEN, AMBER, RED = "#a99bff", "#85dfb2", "#efc780", "#ff9292"
AI_API = "http://127.0.0.1:8765"


class PocketPCShell(tk.Tk):
    def __init__(self):
        super().__init__()
        self.title("PocketPC OS")
        self.configure(bg=BG)
        self.geometry("1240x800")
        self.minsize(900, 620)
        self.ai_window = None
        self.shield_window = None
        self.shield_rows = {}
        self.ai_history = []
        self.ai_chat_models = {}
        self.ai_catalog = {}
        self.ai_task_id = None
        self.ai_chat_busy = False
        self.build()
        self.after(800, self.refresh_status)

    @staticmethod
    def api_request(path, payload=None, timeout=5):
        """Talk only to the local PocketPC AI Kernel API."""
        if not isinstance(path, str) or not path.startswith("/") or path.startswith("//"):
            raise ValueError("Invalid local API path")
        data = None if payload is None else json.dumps(
            payload, ensure_ascii=False
        ).encode("utf-8")
        request = Request(
            AI_API + path,
            data=data,
            method="GET" if data is None else "POST",
            headers={"Accept": "application/json", "Content-Type": "application/json"},
        )
        try:
            with urlopen(request, timeout=timeout) as response:
                raw = response.read(2 * 1024 * 1024)
        except HTTPError as exc:
            try:
                body = json.loads(exc.read(65536).decode("utf-8"))
                detail = str(body.get("error", exc.reason))
            except Exception:
                detail = str(exc.reason)
            raise RuntimeError(f"AI Kernel HTTP {exc.code}: {detail}") from exc
        except URLError as exc:
            raise RuntimeError("PocketPC AI Kernel is not reachable") from exc
        try:
            result = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise RuntimeError("AI Kernel returned invalid JSON") from exc
        if not isinstance(result, dict):
            raise RuntimeError("AI Kernel returned an invalid response")
        return result

    def label(self, parent, text, size=10, color=TEXT, bold=False, **kwargs):
        justify = kwargs.pop("justify", tk.LEFT)
        return tk.Label(
            parent,
            text=text,
            bg=kwargs.pop("bg", parent.cget("bg")),
            fg=color,
            font=("DejaVu Sans", size, "bold" if bold else "normal"),
            anchor=kwargs.pop("anchor", "w"),
            justify=justify,
            **kwargs,
        )

    def button(self, parent, text, command, primary=False):
        return tk.Button(
            parent,
            text=text,
            command=command,
            bg="#34305c" if primary else ALT,
            fg=TEXT,
            activebackground="#41406e",
            activeforeground="#ffffff",
            relief=tk.FLAT,
            bd=0,
            highlightthickness=1,
            highlightbackground=LINE,
            padx=14,
            pady=10,
            cursor="hand2",
            font=("DejaVu Sans", 9, "bold"),
        )

    def build(self):
        root = tk.Frame(self, bg=BG)
        root.pack(fill=tk.BOTH, expand=True)
        side = tk.Frame(root, bg="#0e1729", width=224, padx=18, pady=22)
        side.pack(side=tk.LEFT, fill=tk.Y)
        side.pack_propagate(False)
        self.label(side, "POCKETPC", 19, TEXT, True).pack(anchor="w")
        self.label(side, "AI OPERATING SYSTEM", 8, CYAN, True).pack(
            anchor="w", pady=(3, 28)
        )
        self.button(side, "⌂   Overview", self.show_overview).pack(fill=tk.X, pady=3)
        self.button(side, "✳   AI Workspace", self.open_ai_studio, True).pack(
            fill=tk.X, pady=3
        )
        self.button(side, "⬡   AgentShield", self.open_agent_shield).pack(
            fill=tk.X, pady=3
        )
        self.button(
            side, "▦   Applications",
            lambda: self.module("pocketpc-app-center", "Applications",
                                "built-in applications milestone")
        ).pack(fill=tk.X, pady=3)
        self.button(
            side, "◈   Devices",
            lambda: self.module("pocketpc-control", "Devices",
                                "companion integration milestone")
        ).pack(fill=tk.X, pady=3)
        self.button(
            side, "⚙   System",
            lambda: self.launch("nm-connection-editor", "Network settings")
        ).pack(fill=tk.X, pady=3)
        tk.Frame(side, bg="#0e1729").pack(fill=tk.BOTH, expand=True)
        self.label(side, "DEVELOPMENT PREVIEW", 8, AMBER, True).pack(anchor="w")
        self.label(
            side, "Live session · changes reset after reboot", 8, MUTED,
            wraplength=185
        ).pack(anchor="w", pady=(6, 0))

        self.body = tk.Frame(root, bg=BG, padx=28, pady=24)
        self.body.pack(side=tk.LEFT, fill=tk.BOTH, expand=True)
        self.show_overview()

    def clear_body(self):
        for child in self.body.winfo_children():
            child.destroy()

    def show_overview(self):
        self.clear_body()
        top = tk.Frame(self.body, bg=BG)
        top.pack(fill=tk.X)
        head = tk.Frame(top, bg=BG)
        head.pack(side=tk.LEFT, fill=tk.X, expand=True)
        self.label(head, "YOUR AI-NATIVE DESKTOP", 9, CYAN, True).pack(anchor="w")
        self.label(head, "Welcome to PocketPC", 27, TEXT, True).pack(
            anchor="w", pady=(5, 0)
        )
        self.label(
            head, "Your computer, with a local AI workspace at its centre.",
            10, MUTED
        ).pack(anchor="w", pady=(5, 0))
        self.label(top, "●  LIVE PREVIEW", 9, GREEN, True).pack(
            side=tk.RIGHT, anchor="n"
        )

        hero = tk.Frame(
            self.body, bg=PANEL, highlightthickness=1,
            highlightbackground=LINE, padx=23, pady=21
        )
        hero.pack(fill=tk.X, pady=(23, 17))
        self.label(hero, "POCKETPC OS  /  AI WORKSPACE", 9, PURPLE, True).pack(
            anchor="w"
        )
        self.label(hero, "Your computer. Your AI workspace.", 21, TEXT, True).pack(
            anchor="w", pady=(8, 5)
        )
        self.label(
            hero,
            "AI Studio connects to the on-device PocketPC Kernel. "
            "Install an approved local GGUF model to start offline chat.",
            10, MUTED, wraplength=850
        ).pack(anchor="w")
        self.core_status = self.label(
            hero, "●  Checking PocketPC AI Kernel…", 9, AMBER, True
        )
        self.core_status.pack(anchor="w", pady=(14, 0))

        self.label(self.body, "BUILT-IN WORKSPACES", 9, CYAN, True).pack(
            anchor="w", pady=(2, 0)
        )
        self.label(self.body, "Open a PocketPC module", 17, TEXT, True).pack(
            anchor="w", pady=(4, 7)
        )
        grid = tk.Frame(self.body, bg=BG)
        grid.pack(fill=tk.X)
        grid.grid_columnconfigure(0, weight=1, uniform="cards")
        grid.grid_columnconfigure(1, weight=1, uniform="cards")
        self.card(
            grid, 0, 0, "✳", "AI Studio",
            "Chat, local models, provider routing and AI tasks.",
            self.open_ai_studio, PURPLE
        )
        self.card(
            grid, 0, 1, "◉", "Social Media Studio",
            "Create and manage social content from one workspace.",
            lambda: self.module("pocketpc-social-studio", "Social Media Studio",
                                "built-in applications milestone"), CYAN
        )
        self.card(
            grid, 1, 0, "◈", "PocketPC Control",
            "Local device controls and paired Windows devices.",
            lambda: self.module("pocketpc-control", "PocketPC Control",
                                "companion integration milestone"), GREEN
        )
        self.card(
            grid, 1, 1, "⬡", "AgentShield",
            "Review proposals, approve them, then apply separately.",
            self.open_agent_shield, AMBER
        )

        lower = tk.Frame(self.body, bg=BG)
        lower.pack(fill=tk.BOTH, expand=True, pady=(18, 0))
        status = tk.Frame(
            lower, bg=PANEL, highlightthickness=1,
            highlightbackground=LINE, padx=17, pady=14
        )
        status.pack(side=tk.LEFT, fill=tk.BOTH, expand=True, padx=(0, 8))
        tools = tk.Frame(
            lower, bg=PANEL, highlightthickness=1,
            highlightbackground=LINE, padx=17, pady=14
        )
        tools.pack(side=tk.LEFT, fill=tk.BOTH, expand=True, padx=(8, 0))
        self.label(status, "SYSTEM STATUS", 9, CYAN, True).pack(anchor="w")
        self.system_details = self.label(
            status, "Checking system and AI services…", 9, MUTED
        )
        self.system_details.pack(anchor="w", pady=(9, 0))
        self.label(tools, "SYSTEM TOOLS", 9, CYAN, True).pack(anchor="w")
        row = tk.Frame(tools, bg=PANEL)
        row.pack(anchor="w", pady=(11, 0))
        self.button(
            row, "Files", lambda: self.launch("pcmanfm", "File manager")
        ).pack(side=tk.LEFT, padx=(0, 6))
        self.button(
            row, "Terminal", lambda: self.launch("x-terminal-emulator", "Terminal")
        ).pack(side=tk.LEFT, padx=6)
        self.button(
            row, "Network", lambda: self.launch("nm-connection-editor", "Network settings")
        ).pack(side=tk.LEFT, padx=6)
        self.label(
            tools,
            "Human desktop utilities only. AI agents do not receive terminal access.",
            8, MUTED, wraplength=420
        ).pack(anchor="w", pady=(11, 0))

    def card(self, parent, row, col, icon, title, description, command, accent):
        card = tk.Frame(
            parent, bg=PANEL, highlightthickness=1,
            highlightbackground=LINE, padx=16, pady=13
        )
        card.grid(
            row=row, column=col, sticky="nsew",
            padx=(0, 7) if col == 0 else (7, 0),
            pady=(0, 7) if row == 0 else (7, 0)
        )
        self.label(card, icon, 18, accent, True).pack(anchor="w")
        self.label(card, title, 12, TEXT, True).pack(anchor="w", pady=(5, 2))
        self.label(card, description, 9, MUTED, wraplength=360).pack(
            anchor="w", pady=(0, 9)
        )
        self.button(card, "Open workspace  ↗", command, True).pack(anchor="w")

    def launch(self, executable, title):
        path = shutil.which(executable)
        if not path:
            messagebox.showwarning(
                "Not installed", f"{title} is not installed in this image."
            )
            return
        try:
            subprocess.Popen([path], close_fds=True, start_new_session=True)
        except OSError as exc:
            messagebox.showerror("Could not open application", str(exc))

    def module(self, executable, title, milestone):
        if shutil.which(executable):
            self.launch(executable, title)
        else:
            messagebox.showinfo(
                f"{title} — integration pending",
                f"{title} is planned for PocketPC OS, but its runtime is not "
                f"included in this development image yet. Target: {milestone}."
            )

    def refresh_status(self):
        release, hostname = "Debian GNU/Linux", os.uname().nodename
        try:
            for line in Path("/etc/os-release").read_text(
                encoding="utf-8"
            ).splitlines():
                if line.startswith("PRETTY_NAME="):
                    release = line.split("=", 1)[1].strip().strip('"')
                    break
        except OSError:
            pass

        try:
            health = self.api_request("/health", timeout=2)
            installed = self.api_request("/v1/models/installed", timeout=2).get(
                "models", []
            )
            if health.get("ok") and health.get("service") == "pocketpc-ai-kernel":
                if installed:
                    status = f"●  AI Kernel online · {len(installed)} local model(s) ready"
                    color = GREEN
                else:
                    status = "●  AI Kernel online · install a local model to chat offline"
                    color = AMBER
                ai_detail = (
                    f"AI Kernel: online\nLocal GGUF models: {len(installed)} installed"
                )
            else:
                status = "●  AI Kernel returned an unexpected health response"
                color = RED
                ai_detail = "AI Kernel: health check failed"
        except (RuntimeError, OSError, ValueError) as exc:
            status = "●  AI Kernel offline · " + str(exc)[:90]
            color = RED
            ai_detail = "AI Kernel: offline"

        if hasattr(self, "core_status") and self.core_status.winfo_exists():
            self.core_status.config(text=status, fg=color)
        if hasattr(self, "system_details") and self.system_details.winfo_exists():
            network_ready = shutil.which("nmcli") is not None
            self.system_details.config(
                text=f"Hostname: {hostname}\nBase: {release}\n{ai_detail}\n"
                f"Network: {'NetworkManager available' if network_ready else 'network tools missing'}\n"
                "Session: live (runtime changes are temporary)"
            )
        self.after(10000, self.refresh_status)

    def agent_shield_open(self):
        return self.shield_window is not None and self.shield_window.winfo_exists()

    def close_agent_shield(self):
        if self.agent_shield_open():
            self.shield_window.destroy()
        self.shield_window = None
        self.shield_rows = {}

    def open_agent_shield(self):
        if self.agent_shield_open():
            self.shield_window.deiconify()
            self.shield_window.lift()
            self.refresh_agent_shield()
            return

        win = tk.Toplevel(self)
        self.shield_window = win
        win.title("PocketPC · AgentShield")
        win.configure(bg=BG)
        win.geometry("960x680")
        win.minsize(760, 540)
        win.protocol("WM_DELETE_WINDOW", self.close_agent_shield)

        style = ttk.Style(win)
        try:
            style.theme_use("clam")
        except tk.TclError:
            pass
        style.configure(
            "Pocket.Treeview", background=ALT, fieldbackground=ALT,
            foreground=TEXT, rowheight=30, bordercolor=LINE,
            lightcolor=LINE, darkcolor=LINE
        )
        style.map(
            "Pocket.Treeview",
            background=[("selected", "#34305c")],
            foreground=[("selected", "#ffffff")]
        )
        style.configure(
            "Pocket.Treeview.Heading", background=PANEL,
            foreground=CYAN, relief=tk.FLAT
        )

        header = tk.Frame(win, bg=BG, padx=22, pady=18)
        header.pack(fill=tk.X)
        self.label(header, "POCKETPC / SECURITY CENTER", 9, CYAN, True).pack(anchor="w")
        self.label(header, "AgentShield", 24, TEXT, True).pack(
            anchor="w", pady=(4, 0)
        )
        self.shield_status = self.label(
            header, "Loading approval ledger…", 9, AMBER, True
        )
        self.shield_status.pack(anchor="w", pady=(6, 0))

        body = tk.Frame(win, bg=BG, padx=22)
        body.pack(fill=tk.BOTH, expand=True)
        self.label(body, "ACTION PROPOSALS", 8, CYAN, True).pack(anchor="w")
        columns = ("title", "action", "source", "status")
        self.shield_tree = ttk.Treeview(
            body, columns=columns, show="headings", height=8,
            style="Pocket.Treeview", selectmode="browse"
        )
        for name, heading, width in (
            ("title", "Proposal", 300),
            ("action", "Allowed action", 150),
            ("source", "Source", 120),
            ("status", "Status", 110),
        ):
            self.shield_tree.heading(name, text=heading)
            self.shield_tree.column(name, width=width, minwidth=85, anchor=tk.W)
        self.shield_tree.pack(fill=tk.X, pady=(6, 12))
        self.shield_tree.bind("<<TreeviewSelect>>", self.on_agent_shield_select)

        self.label(body, "SELECTED PROPOSAL", 8, CYAN, True).pack(anchor="w")
        detail_frame = tk.Frame(
            body, bg=PANEL, highlightthickness=1,
            highlightbackground=LINE
        )
        detail_frame.pack(fill=tk.BOTH, expand=True, pady=(6, 12))
        self.shield_detail = scrolledtext.ScrolledText(
            detail_frame, wrap=tk.WORD, state=tk.DISABLED,
            bg="#0d1527", fg=TEXT, insertbackground=TEXT,
            relief=tk.FLAT, borderwidth=0, padx=14, pady=12,
            font=("DejaVu Sans", 9)
        )
        self.shield_detail.pack(fill=tk.BOTH, expand=True)

        footer = tk.Frame(win, bg=BG, padx=22, pady=12)
        footer.pack(fill=tk.X)
        self.shield_approve_button = self.button(
            footer, "Approve proposal", self.approve_agent_proposal, True
        )
        self.shield_approve_button.pack(side=tk.LEFT, padx=(0, 8))
        self.shield_apply_button = self.button(
            footer, "Apply approved action", self.apply_agent_proposal
        )
        self.shield_apply_button.pack(side=tk.LEFT, padx=8)
        self.button(footer, "Refresh", self.refresh_agent_shield).pack(
            side=tk.RIGHT
        )
        self.label(
            win,
            "Two separate confirmations. Only allowlisted memory.save is available; no shell or terminal actions.",
            8, MUTED
        ).pack(anchor="w", padx=24, pady=(0, 12))
        self.refresh_agent_shield()

    def on_agent_shield_select(self, _event=None):
        if not self.agent_shield_open():
            return
        selected = self.shield_tree.selection()
        row = self.shield_rows.get(selected[0]) if selected else None
        self.shield_detail.configure(state=tk.NORMAL)
        self.shield_detail.delete("1.0", tk.END)
        if row:
            arguments = row.get("arguments", {})
            findings = row.get("shield", {}).get("findings", [])
            details = [
                "Status: " + str(row.get("status", "unknown")),
                "Action: " + str(row.get("action", "")),
                "Source: " + str(row.get("source", "")),
                "",
                "Description:",
                str(row.get("description", "")) or "(No description)",
                "",
                "Proposed memory title:",
                str(arguments.get("title", "")),
                "",
                "Proposed memory content:",
                str(arguments.get("content", "")),
                "",
                "AgentShield findings:",
                json.dumps(findings, ensure_ascii=False) if findings else "None",
            ]
            self.shield_detail.insert(tk.END, "\n".join(details))
        else:
            self.shield_detail.insert(
                tk.END, "Select a proposal to inspect its details."
            )
        self.shield_detail.configure(state=tk.DISABLED)
        status = row.get("status") if row else None
        self.shield_approve_button.configure(
            state=tk.NORMAL if status == "pending" else tk.DISABLED
        )
        self.shield_apply_button.configure(
            state=tk.NORMAL if status == "approved" else tk.DISABLED
        )

    def refresh_agent_shield(self):
        if not self.agent_shield_open():
            return
        try:
            rows = self.api_request("/v1/approvals", timeout=5).get(
                "approvals", []
            )
            self.shield_rows = {
                str(row["id"]): row for row in rows
                if isinstance(row, dict) and isinstance(row.get("id"), str)
            }
            for item in self.shield_tree.get_children():
                self.shield_tree.delete(item)
            for ident, row in self.shield_rows.items():
                args = row.get("arguments", {})
                title = str(args.get("title", row.get("description", "Proposal")))[:100]
                self.shield_tree.insert(
                    "", tk.END, iid=ident,
                    values=(
                        title, str(row.get("action", "")),
                        str(row.get("source", "")), str(row.get("status", "unknown"))
                    )
                )
            count = len(self.shield_rows)
            self.shield_status.config(
                text=f"Kernel online · {count} proposal(s) in the approval ledger",
                fg=GREEN if count else MUTED
            )
            children = self.shield_tree.get_children()
            if children:
                self.shield_tree.selection_set(children[0])
                self.on_agent_shield_select()
            else:
                self.on_agent_shield_select()
        except (RuntimeError, OSError, ValueError, TypeError) as exc:
            self.shield_status.config(
                text="AgentShield unavailable · " + str(exc)[:110], fg=RED
            )
            self.shield_rows = {}
            for item in self.shield_tree.get_children():
                self.shield_tree.delete(item)
            self.on_agent_shield_select()

    def selected_agent_proposal(self):
        if not self.agent_shield_open():
            return None
        selected = self.shield_tree.selection()
        if not selected:
            return None
        ident = selected[0]
        if (len(ident) != 17 or not ident.startswith("appr-")
                or any(char not in "0123456789abcdef" for char in ident[5:])):
            raise ValueError("Invalid approval record identifier")
        return self.shield_rows.get(ident)

    def approve_agent_proposal(self):
        try:
            row = self.selected_agent_proposal()
            if not row or row.get("status") != "pending":
                return
            title = str(row.get("arguments", {}).get("title", "this proposal"))
            if not messagebox.askyesno(
                "Approve AgentShield proposal",
                f"Approve “{title}”?\n\n"
                "This only records approval. It does not apply the action."
            ):
                return
            self.api_request(
                f"/v1/approvals/{row['id']}/approve",
                {"confirm": True}, timeout=8
            )
            self.refresh_agent_shield()
            self.shield_status.config(
                text="Proposal approved. Applying it is a separate action.",
                fg=GREEN
            )
        except (RuntimeError, OSError, ValueError, TypeError) as exc:
            messagebox.showerror("AgentShield approval failed", str(exc))

    def apply_agent_proposal(self):
        try:
            row = self.selected_agent_proposal()
            if not row or row.get("status") != "approved":
                return
            args = row.get("arguments", {})
            title = str(args.get("title", "approved action"))
            if not messagebox.askyesno(
                "Apply approved action",
                f"Apply “{title}” now?\n\n"
                "This performs the allowlisted local memory.save action."
            ):
                return
            result = self.api_request(
                f"/v1/approvals/{row['id']}/apply",
                {"confirm": True}, timeout=15
            )
            self.refresh_agent_shield()
            applied = result.get("approval", {}).get("status") == "applied"
            self.shield_status.config(
                text="Action applied successfully." if applied else "Apply request completed; inspect the ledger.",
                fg=GREEN if applied else AMBER
            )
        except (RuntimeError, OSError, ValueError, TypeError) as exc:
            messagebox.showerror("AgentShield apply failed", str(exc))

    def open_ai_studio(self):
        if self.ai_window is not None and self.ai_window.winfo_exists():
            self.ai_window.deiconify()
            self.ai_window.lift()
            self.refresh_ai_models()
            return

        win = tk.Toplevel(self)
        self.ai_window = win
        win.title("PocketPC · AI Studio")
        win.configure(bg=BG)
        style = ttk.Style(win)
        try:
            style.theme_use("clam")
        except tk.TclError:
            pass
        style.configure(
            "Pocket.TCombobox", fieldbackground=ALT, background=ALT,
            foreground=TEXT, arrowcolor=TEXT, bordercolor=LINE,
            lightcolor=LINE, darkcolor=LINE
        )
        style.map(
            "Pocket.TCombobox",
            fieldbackground=[("readonly", ALT)],
            foreground=[("readonly", TEXT)]
        )
        win.geometry("980x720")
        win.minsize(760, 560)
        win.protocol("WM_DELETE_WINDOW", self.close_ai_studio)
        self.ai_history = []
        self.ai_chat_models = {}
        self.ai_catalog = {}
        self.ai_task_id = None
        self.ai_chat_busy = False

        header = tk.Frame(win, bg=BG, padx=22, pady=18)
        header.pack(fill=tk.X)
        self.label(header, "POCKETPC / AI STUDIO", 9, CYAN, True).pack(anchor="w")
        self.label(header, "Local AI Workspace", 23, TEXT, True).pack(
            anchor="w", pady=(4, 0)
        )
        self.ai_status = self.label(
            header, "Connecting to the local AI Kernel…", 9, AMBER, True
        )
        self.ai_status.pack(anchor="w", pady=(6, 0))

        controls = tk.Frame(
            win, bg=PANEL, highlightthickness=1,
            highlightbackground=LINE, padx=14, pady=12
        )
        controls.pack(fill=tk.X, padx=22, pady=(0, 12))
        self.label(controls, "CHAT MODEL", 8, CYAN, True).grid(
            row=0, column=0, sticky="w"
        )
        self.ai_model_var = tk.StringVar()
        self.ai_model_combo = ttk.Combobox(
            controls, textvariable=self.ai_model_var,
            state="readonly", width=43, style="Pocket.TCombobox"
        )
        self.ai_model_combo.grid(row=1, column=0, sticky="ew", padx=(0, 10), pady=(5, 0))
        self.label(controls, "LOCAL MODEL CATALOG", 8, CYAN, True).grid(
            row=0, column=1, sticky="w"
        )
        self.ai_catalog_var = tk.StringVar()
        self.ai_catalog_combo = ttk.Combobox(
            controls, textvariable=self.ai_catalog_var,
            state="readonly", width=38, style="Pocket.TCombobox"
        )
        self.ai_catalog_combo.grid(row=1, column=1, sticky="ew", padx=(0, 10), pady=(5, 0))
        self.button(controls, "Refresh", self.refresh_ai_models).grid(
            row=1, column=2, padx=(0, 6), pady=(5, 0)
        )
        self.button(
            controls, "Install model", self.install_selected_model, True
        ).grid(row=1, column=3, pady=(5, 0))
        controls.grid_columnconfigure(0, weight=1)
        controls.grid_columnconfigure(1, weight=1)

        transcript_frame = tk.Frame(
            win, bg=PANEL, highlightthickness=1, highlightbackground=LINE
        )
        transcript_frame.pack(fill=tk.BOTH, expand=True, padx=22, pady=(0, 12))
        self.ai_transcript = scrolledtext.ScrolledText(
            transcript_frame, wrap=tk.WORD, state=tk.DISABLED,
            bg="#0d1527", fg=TEXT, insertbackground=TEXT,
            relief=tk.FLAT, borderwidth=0, padx=16, pady=14,
            font=("DejaVu Sans", 10)
        )
        self.ai_transcript.pack(fill=tk.BOTH, expand=True)
        self.ai_transcript.tag_configure("role", foreground=CYAN, font=("DejaVu Sans", 9, "bold"))
        self.ai_transcript.tag_configure("error", foreground=RED)

        footer = tk.Frame(win, bg=BG, padx=22, pady=10)
        footer.pack(fill=tk.X)
        self.ai_memory_var = tk.BooleanVar(value=False)
        tk.Checkbutton(
            footer, text="Use saved memory", variable=self.ai_memory_var,
            bg=BG, fg=MUTED, activebackground=BG, activeforeground=TEXT,
            selectcolor=PANEL, font=("DejaVu Sans", 8)
        ).pack(side=tk.LEFT, padx=(0, 12))
        self.ai_input = tk.Entry(
            footer, bg=PANEL, fg=TEXT, insertbackground=TEXT,
            relief=tk.FLAT, highlightthickness=1, highlightbackground=LINE,
            font=("DejaVu Sans", 10)
        )
        self.ai_input.pack(side=tk.LEFT, fill=tk.X, expand=True, ipady=11, padx=(0, 8))
        self.ai_input.bind("<Return>", self.send_chat_event)
        self.ai_send_button = self.button(footer, "Send", self.send_chat, True)
        self.ai_send_button.pack(side=tk.RIGHT)
        self.ai_task_status = self.label(
            win, "Model downloads require confirmation and are checksum-verified.",
            8, MUTED
        )
        self.ai_task_status.pack(anchor="w", padx=24, pady=(0, 12))

        self.append_chat(
            "PocketPC",
            "AI Studio is connected to the local Kernel API. "
            "Choose an installed model to chat, or select a model from the catalog "
            "and confirm its download. A local model is needed for offline chat."
        )
        self.refresh_ai_models()

    def close_ai_studio(self):
        if self.ai_window is not None and self.ai_window.winfo_exists():
            self.ai_window.destroy()
        self.ai_window = None

    def ai_window_open(self):
        return self.ai_window is not None and self.ai_window.winfo_exists()

    def append_chat(self, role, content, error=False):
        if not self.ai_window_open():
            return
        self.ai_transcript.configure(state=tk.NORMAL)
        self.ai_transcript.insert(tk.END, f"{role}\n", "error" if error else "role")
        self.ai_transcript.insert(tk.END, str(content).strip() + "\n\n")
        self.ai_transcript.configure(state=tk.DISABLED)
        self.ai_transcript.see(tk.END)

    def refresh_ai_models(self):
        if not self.ai_window_open():
            return
        try:
            models = self.api_request("/v1/models", timeout=4).get("models", [])
            catalog = self.api_request("/v1/models/catalog", timeout=4).get(
                "models", []
            )
            installed = self.api_request("/v1/models/installed", timeout=4).get(
                "models", []
            )
            self.ai_chat_models = {}
            chat_labels = []
            for item in models:
                if not isinstance(item, dict) or not item.get("id"):
                    continue
                provider = str(item.get("provider", "unknown"))
                name = str(item.get("name", provider))
                ident = str(item["id"])
                label = f"{provider} · {name} [{ident}]"
                self.ai_chat_models[label] = item
                chat_labels.append(label)
            self.ai_model_combo["values"] = chat_labels
            if chat_labels:
                current = self.ai_model_var.get()
                if current not in self.ai_chat_models:
                    preferred = next(
                        (x for x in chat_labels
                         if self.ai_chat_models[x].get("local") is True),
                        chat_labels[0]
                    )
                    self.ai_model_var.set(preferred)
            else:
                self.ai_model_var.set("")

            installed_ids = {
                str(x.get("id")) for x in installed if isinstance(x, dict)
            }
            self.ai_catalog = {}
            catalog_labels = []
            for item in catalog:
                if not isinstance(item, dict) or not item.get("id"):
                    continue
                ident = str(item["id"])
                name = str(item.get("name", ident))
                size = str(item.get("estimated_size", "size varies"))
                suffix = " · installed" if ident in installed_ids else ""
                label = f"{name} ({size}){suffix}"
                self.ai_catalog[label] = item
                catalog_labels.append(label)
            self.ai_catalog_combo["values"] = catalog_labels
            if catalog_labels and self.ai_catalog_var.get() not in self.ai_catalog:
                self.ai_catalog_var.set(catalog_labels[0])

            if installed:
                self.ai_status.config(
                    text=f"Kernel online · {len(installed)} local model(s) installed",
                    fg=GREEN
                )
            elif models:
                self.ai_status.config(
                    text="Kernel online · no local GGUF model installed yet",
                    fg=AMBER
                )
            else:
                self.ai_status.config(
                    text="Kernel online · install a local model to begin offline chat",
                    fg=AMBER
                )
        except (RuntimeError, OSError, ValueError) as exc:
            self.ai_status.config(text=f"Kernel unavailable · {str(exc)[:120]}", fg=RED)
            self.ai_model_combo["values"] = []
            self.ai_catalog_combo["values"] = []
            self.ai_model_var.set("")
            self.ai_catalog_var.set("")

    def install_selected_model(self):
        if not self.ai_window_open():
            return
        item = self.ai_catalog.get(self.ai_catalog_var.get())
        if not item:
            messagebox.showinfo("Choose a model", "Select a model from the local catalog first.")
            return
        name = str(item.get("name", item.get("id", "local model")))
        size = str(item.get("estimated_size", "unknown size"))
        confirmed = messagebox.askyesno(
            "Confirm local model download",
            f"Download {name} ({size})?\n\n"
            "The model will be stored on this computer. Its SHA-256 checksum "
            "and GGUF file signature will be verified before installation."
        )
        if not confirmed:
            return
        try:
            result = self.api_request(
                "/v1/models/pull",
                {"model": str(item["id"]), "confirm": True},
                timeout=8
            )
            task = result.get("task", {})
            task_id = task.get("id") if isinstance(task, dict) else None
            if not task_id:
                raise RuntimeError("Kernel did not return a download task ID")
            self.ai_task_id = str(task_id)
            self.ai_task_status.config(
                text=f"Download queued: {name}. Checking progress…", fg=AMBER
            )
            self.after(1200, lambda: self.poll_model_task(str(task_id)))
        except (RuntimeError, OSError, ValueError) as exc:
            self.ai_task_status.config(text=f"Could not start download: {exc}", fg=RED)

    def poll_model_task(self, task_id):
        if not self.ai_window_open() or self.ai_task_id != task_id:
            return
        try:
            rows = self.api_request("/v1/tasks", timeout=4).get("tasks", [])
            task = next(
                (x for x in rows if isinstance(x, dict) and x.get("id") == task_id),
                None
            )
            if task is None:
                self.ai_task_status.config(
                    text="Download task is no longer available. Refresh model list.",
                    fg=AMBER
                )
                self.ai_task_id = None
                return
            status = str(task.get("status", "unknown"))
            progress = int(task.get("progress", 0) or 0)
            detail = str(task.get("detail", "")).strip()
            self.ai_task_status.config(
                text=f"Model download: {status} · {progress}%"
                + (f" · {detail}" if detail else ""),
                fg=GREEN if status == "completed" else RED if status == "failed" else AMBER
            )
            if status == "completed":
                self.ai_task_id = None
                self.refresh_ai_models()
                return
            if status in ("failed", "cancelled"):
                self.ai_task_id = None
                return
            self.after(1500, lambda: self.poll_model_task(task_id))
        except (RuntimeError, OSError, ValueError) as exc:
            self.ai_task_status.config(text=f"Download status unavailable: {exc}", fg=RED)
            self.after(2500, lambda: self.poll_model_task(task_id))

    def send_chat_event(self, _event):
        self.send_chat()
        return "break"

    def send_chat(self):
        if not self.ai_window_open() or self.ai_chat_busy:
            return
        prompt = self.ai_input.get().strip()
        if not prompt:
            return
        label = self.ai_model_var.get()
        selected = self.ai_chat_models.get(label, {})
        if not selected:
            messagebox.showinfo(
                "No chat model available",
                "Install a local model from the catalog before starting an offline chat."
            )
            return

        provider = str(selected.get("provider", ""))
        model = str(selected.get("id", ""))
        history = list(self.ai_history[-22:])
        use_memory = bool(self.ai_memory_var.get())
        self.ai_input.delete(0, tk.END)
        self.append_chat("You", prompt)
        self.ai_history.append({"role": "user", "content": prompt})
        self.ai_chat_busy = True
        self.ai_send_button.configure(state=tk.DISABLED)
        self.ai_status.config(text=f"Thinking with {provider}…", fg=AMBER)

        payload = {
            "prompt": prompt,
            "history": history,
            "provider": provider,
            "model": model,
            "use_memory": use_memory,
        }

        def worker():
            try:
                result = self.api_request("/v1/chat", payload, timeout=180)
                reply = result.get("content", result.get("text", result.get("response", "")))
                if not isinstance(reply, str):
                    reply = json.dumps(reply, ensure_ascii=False)
                if not reply.strip():
                    raise RuntimeError("The selected model returned an empty response")
                self.after(0, lambda: self.finish_chat(reply, None))
            except Exception as exc:
                error_text = str(exc)
                self.after(0, lambda error_text=error_text: self.finish_chat("", error_text))

        threading.Thread(target=worker, name="pocketpc-ai-chat", daemon=True).start()

    def finish_chat(self, reply, error):
        self.ai_chat_busy = False
        if not self.ai_window_open():
            return
        self.ai_send_button.configure(state=tk.NORMAL)
        if error:
            self.append_chat("AI Kernel error", error, error=True)
            self.ai_status.config(text="Request failed · check model and Kernel status", fg=RED)
        else:
            self.ai_history.append({"role": "assistant", "content": reply})
            self.append_chat("PocketPC AI", reply)
            self.ai_status.config(text="Response received from the selected model", fg=GREEN)


if __name__ == "__main__":
    PocketPCShell().mainloop()

