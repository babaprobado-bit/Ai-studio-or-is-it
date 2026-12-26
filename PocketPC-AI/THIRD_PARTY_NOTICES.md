# Third-party projects and license boundary

PocketPC AI contains original integration code and bundles the Windows Skydive v0.2.3 executable in its Windows package. No Skydive source code is copied into this repository.

| Project | Intended use | Upstream license | Current integration |
|---|---|---|---|
| Windows Skydive | Windows accessibility, screenshot, mouse and keyboard MCP engine | MIT | Pinned v0.2.3 Windows executable bundled separately; see third-party/Windows-Skydive-LICENSE.txt |
| HopToDesk | Alternative local MCP control adapter and optional web client | AGPL-3.0 | Talks to the installed application's documented local MCP interface |
| RustDesk | Alternative remote-desktop engine | AGPL-3.0 | Evaluation reference only |
| MeshCentral | Web device-management option | Apache-2.0 | Evaluation/reference link only |
| Apache Guacamole | Browser gateway for existing RDP/VNC/SSH services | Apache-2.0 | Evaluation/reference link only |

## Upstream references

- Windows Skydive source and release: https://github.com/DollarAkshay/Windows-Skydive (v0.2.3, MIT)
- HopToDesk source and license: https://gitlab.com/hoptodesk/hoptodesk
- HopToDesk MCP documentation: https://help.hoptodesk.com/
- RustDesk client: https://github.com/rustdesk/rustdesk
- RustDesk server: https://github.com/rustdesk/rustdesk-server
- MeshCentral: https://github.com/Ylianst/MeshCentral
- Apache Guacamole: https://github.com/apache/guacamole-client

## Important

- Windows Skydive is distributed as an independent executable. Its MIT license text is included in third-party/Windows-Skydive-LICENSE.txt and must remain with redistributed copies.
- Do not copy or statically link AGPL components into this Apache-2.0 repository without a separate license review and an explicit product licensing decision.
- Preserve each third-party project's notices and license terms when packaging or redistributing it.
- Recheck each upstream repository's current license and the licenses of its dependencies before packaging or distributing a third-party component.
- Provider names and external links do not imply endorsement, partnership, or inclusion of upstream code.