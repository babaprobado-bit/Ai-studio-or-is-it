# Notion r2 import record

- Notion source: https://app.notion.com/p/4267b0fa543b8132bd7fd6ab2b49a0ea
- Notion page last edited: 2026-11-28
- Base source repository: https://github.com/babaprobado-bit/A-studio
- Base source commit: e9727aa51142bbfffdd20cce8d67ef58350b7902
- Imported file: src/main.js from the 25-part Notion r2 page, reconstructed here as the current AI Studio src/main.js.
- Reconstruction: all 25 ordered parts were present; the 17 parts explicitly identified by the Notion page as escaped were decoded; the other 8 were kept unchanged.
- Validation: the first three chunk byte counts matched their Notion metadata and their SHA-256 prefixes matched; reconstructed file has 2,167 newline-delimited lines and a final newline; no documented escaped-quote/double-backslash artefacts remain.
- The Notion cleanup note says 16 script tests, workshop smoke, site smoke, and Vite build passed on its clean working copy. Those tests were not rerun as part of this repository transfer.
- Do not replace the provenance baseline in the original A-studio repository. This destination is an independent workspace copy.
- Test-fixture adjustment: a fake GitHub token in test-agent-systems.mjs is assembled at runtime rather than stored as a static token-like string, preserving the scanner test while avoiding a false positive from repository secret scanning.\n