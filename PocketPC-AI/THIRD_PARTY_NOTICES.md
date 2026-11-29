# Third-party projects and license boundary

PocketPC AI currently contains original integration scaffolding only. No source files, binaries, icons, or copied implementation code from the projects below are bundled.

| Project | Intended use | Upstream license | Current integration |
|---|---|---|---|
| HopToDesk | First local MCP control adapter and optional web client | AGPL-3.0 | Talks to the installed application's documented local MCP interface |
| RustDesk | Alternative remote-desktop engine | AGPL-3.0 | Evaluation reference only |
| MeshCentral | Web device-management option | Apache-2.0 | Evaluation/reference link only |
| Apache Guacamole | Browser gateway for existing RDP/VNC/SSH services | Apache-2.0 | Evaluation/reference link only |

## Upstream references

- HopToDesk source and license: https://gitlab.com/hoptodesk/hoptodesk
- HopToDesk MCP documentation: https://help.hoptodesk.com/
- RustDesk client: https://github.com/rustdesk/rustdesk
- RustDesk server: https://github.com/rustdesk/rustdesk-server
- MeshCentral: https://github.com/Ylianst/MeshCentral
- Apache Guacamole: https://github.com/apache/guacamole-client

## Important

- Do not copy or statically link AGPL components into this Apache-2.0 repository without a separate license review and an explicit product licensing decision.
- A future external-process or network integration must still preserve the upstream project's notices and follow its terms.
- Recheck each upstream repository's current license and the licenses of its dependencies before packaging or distributing a third-party component.
- Provider names and external links do not imply endorsement, partnership, or inclusion of upstream code.