export interface CrmProviderConfig {
  id: string;
  displayName: string;
  shortName: string;
  description: string;
  apiKeyHelpUrl: string;
  apiKeyHelpText: string;
  apiKeyPlaceholder: string;
  supportsAgentSync: boolean;
  supportsTagSync: boolean;
}

export const CRM_PROVIDERS: CrmProviderConfig[] = [
  {
    id: "followupboss",
    displayName: "Follow Up Boss",
    shortName: "FUB",
    description: "Two-way sync with agents, leads, tags, and notes.",
    apiKeyHelpUrl: "https://app.followupboss.com/2/admin/api",
    apiKeyHelpText: "Find your API key in Admin → API",
    apiKeyPlaceholder: "Paste your Follow Up Boss API key",
    supportsAgentSync: true,
    supportsTagSync: true,
  },
  {
    id: "kvcore",
    displayName: "kvCORE",
    shortName: "kvCORE",
    description: "Sync leads, agents, and tags with Inside Real Estate.",
    apiKeyHelpUrl: "https://kvcore.com/support",
    apiKeyHelpText: "Find your API key in Settings → API",
    apiKeyPlaceholder: "Paste your kvCORE API key",
    supportsAgentSync: true,
    supportsTagSync: true,
  },
  {
    id: "sierra",
    displayName: "Sierra Interactive",
    shortName: "Sierra",
    description: "Push qualified leads and notes into Sierra.",
    apiKeyHelpUrl: "https://support.sierrainteractive.com",
    apiKeyHelpText: "Find your API key in Admin → Integrations",
    apiKeyPlaceholder: "Paste your Sierra Interactive API key",
    supportsAgentSync: true,
    supportsTagSync: true,
  },
  {
    id: "liondesk",
    displayName: "LionDesk",
    shortName: "LionDesk",
    description: "Push qualified leads and notes into LionDesk.",
    apiKeyHelpUrl: "https://help.liondesk.com",
    apiKeyHelpText: "Find your API key in Settings → API",
    apiKeyPlaceholder: "Paste your LionDesk API key",
    supportsAgentSync: false,
    supportsTagSync: true,
  },
];

export function getCrmProviderConfig(id: string): CrmProviderConfig | undefined {
  return CRM_PROVIDERS.find((p) => p.id === id);
}
