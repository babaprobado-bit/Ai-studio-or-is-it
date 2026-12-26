const PROVIDERS = [
  {
    id: 'skydive',
    name: 'Windows Skydive',
    role: 'Primary desktop control',
    kind: 'local-mcp',
    description: 'Windows accessibility, screen capture, mouse and keyboard through a local-only MCP service.',
    website: 'https://github.com/DollarAkshay/Windows-Skydive',
    license: 'MIT',
    integration: 'Bundled Windows Skydive v0.2.3 binary; PocketPC connects only to its loopback MCP endpoint.'
  },
  {
    id: 'hoptodesk',
    name: 'HopToDesk',
    role: 'Primary adapter',
    kind: 'local-mcp',
    description: 'Windows screen and input tools through its authenticated local MCP service.',
    website: 'https://www.hoptodesk.com/',
    webClient: 'https://web.hoptodesk.com/',
    license: 'AGPL-3.0',
    integration: 'External application; no HopToDesk source is bundled.'
  },
  {
    id: 'rustdesk',
    name: 'RustDesk',
    role: 'Remote-desktop alternative',
    kind: 'external-engine',
    description: 'Cross-platform remote desktop and self-hostable rendezvous/relay options.',
    website: 'https://rustdesk.com/',
    license: 'AGPL-3.0',
    integration: 'Evaluation/launch target only; no RustDesk source is bundled.'
  },
  {
    id: 'meshcentral',
    name: 'MeshCentral',
    role: 'Web device management',
    kind: 'external-web',
    description: 'Browser-based device management and remote administration console.',
    website: 'https://meshcentral.com/',
    license: 'Apache-2.0',
    integration: 'External server link; no MeshCentral source is bundled.'
  },
  {
    id: 'guacamole',
    name: 'Apache Guacamole',
    role: 'Browser gateway',
    kind: 'external-web',
    description: 'HTML5 gateway for existing RDP, VNC and SSH services.',
    website: 'https://guacamole.apache.org/',
    license: 'Apache-2.0',
    integration: 'External gateway link; no Guacamole source is bundled.'
  }
];

export function getProviderCatalog() {
  return PROVIDERS.map((provider) => ({
    ...provider,
    configured: provider.id === 'hoptodesk'
      ? Boolean(process.env.HOPTODESK_MCP_CONFIG)
      : provider.id === 'skydive'
        ? Boolean(process.env.WINDOWS_SKYDIVE_CONFIG_FILE || process.env.WINDOWS_SKYDIVE_TOKEN_FILE)
        : Boolean(process.env[provider.id.toUpperCase() + '_URL'])
  }));
}

export function getProvider(id) {
  return PROVIDERS.find((provider) => provider.id === id) ?? null;
}