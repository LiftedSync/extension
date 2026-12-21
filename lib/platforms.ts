import type { Platform } from './types';

interface PlatformRule {
  domains: string[];
  pathPrefix?: string;
}

interface PlatformConfig {
  rules: PlatformRule[];
  label: string;
}

const PLATFORM_CONFIGS: Record<Platform, PlatformConfig> = {
  youtube: {
    rules: [{ domains: ['youtube.com', 'youtu.be'] }],
    label: 'YouTube',
  },
  crunchyroll: {
    rules: [{ domains: ['crunchyroll.com'] }],
    label: 'Crunchyroll',
  },
  netflix: {
    rules: [{ domains: ['netflix.com'] }],
    label: 'Netflix',
  },
  primevideo: {
    rules: [
      { domains: ['primevideo.com'] },
      { domains: ['amazon.com', 'amazon.de'], pathPrefix: '/gp/video' },
    ],
    label: 'Prime Video',
  },
};

function matchesDomain(hostname: string, domain: string): boolean {
  return hostname === domain || hostname.endsWith(`.${domain}`);
}

function parseHttpUrl(url: string): URL | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function matchesPlatformConfig(parsed: URL, config: PlatformConfig): boolean {
  const hostname = parsed.hostname.toLowerCase();
  return config.rules.some((rule) => {
    const hostMatches = rule.domains.some((domain) => matchesDomain(hostname, domain));
    if (!hostMatches) return false;
    return rule.pathPrefix ? parsed.pathname.startsWith(rule.pathPrefix) : true;
  });
}

export function detectPlatformFromUrl(url: string): Platform | null {
  const parsed = parseHttpUrl(url);
  if (!parsed) return null;
  for (const [platform, config] of Object.entries(PLATFORM_CONFIGS)) {
    if (matchesPlatformConfig(parsed, config)) {
      return platform as Platform;
    }
  }
  return null;
}

export function isSupportedUrl(url: string): boolean {
  return detectPlatformFromUrl(url) !== null;
}

export function isValidUrlForPlatform(url: string, platform: Platform): boolean {
  const parsed = parseHttpUrl(url);
  if (!parsed) return false;
  return matchesPlatformConfig(parsed, PLATFORM_CONFIGS[platform]);
}

export function getPlatformLabel(platform: Platform): string {
  return PLATFORM_CONFIGS[platform].label;
}
