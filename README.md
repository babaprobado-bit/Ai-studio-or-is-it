# AI Studio + PocketPC AI

This repository is a workspace for two separate products. They are deliberately kept in independent folders and have separate builds, dependencies, releases, and security boundaries.

## 1. AI Studio

**Folder:** AI-Studio/

The first project is AI Studio, imported from the original babaprobado-bit/A-studio repository at source commit e9727aa51142bbfffdd20cce8d67ef58350b7902, with the newer Notion r2 src/main.js cleanup applied. See AI-Studio/NOTION-R2-IMPORT.md for provenance and validation notes.

The original source repository and its pull request remain independent and are not modified by this import.

## 2. PocketPC AI

**Folder:** PocketPC-AI/

PocketPC AI is a separate Android + Web + Windows remote-PC-control product. Its Windows Agent, remote display/input layer, pairing, permissions, and AI orchestration are planned independently. See its README and ARCHITECTURE documents.

## Separation rules

- Do not merge either application's code, dependencies, storage, signing keys, or release workflows by default.
- Any future AI Studio ↔ PocketPC AI integration must use a documented API/connector and explicit permissions.
- Remote actions initiated by an AI agent require clear user approval before execution.
- Never commit real API keys, passwords, access tokens, signing keys, .env files, personal data, or local device credentials.
- Changes to the original AI Studio repository must be made there under its own branch/PR rules, not through this workspace.
