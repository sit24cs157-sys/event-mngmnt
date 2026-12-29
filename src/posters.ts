import type { PosterTheme } from './types';

function escapeSvgText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Generates clean, editorial geometric poster SVG artwork inspired by
 * Chennai coastal horizons, Madras weave patterns, and heritage arches.
 */
export function renderEditorialPosterSvg(
  theme: PosterTheme,
  kicker: string,
  title: string
): string {
  const safeKicker = escapeSvgText(kicker.slice(0, 28));
  const words = title.split(/\s+/);
  const line1 = escapeSvgText(words.slice(0, 2).join(' '));
  const line2 = escapeSvgText(words.slice(2, 5).join(' '));

  if (theme === 'wcc') {
    // Women's Christian College: heritage cream, warm ochre arches, deep slate
    return `
      <svg class="poster-art" viewBox="0 0 640 480" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${escapeSvgText(title)} poster artwork">
        <rect width="640" height="480" fill="#efe6d6"/>
        <path d="M0 320 Q160 270 320 320 T640 320 L640 480 L0 480 Z" fill="#0b3c49"/>
        <rect x="48" y="48" width="170" height="240" rx="85" fill="#c87d4b" opacity="0.92"/>
        <rect x="236" y="88" width="170" height="200" rx="85" fill="#0f6a7b" opacity="0.9"/>
        <rect x="424" y="128" width="168" height="160" rx="84" fill="#d9a15b" opacity="0.9"/>
        <circle cx="133" cy="133" r="34" fill="#f7f5f0"/>
        <line x1="48" y1="360" x2="592" y2="360" stroke="#f7f5f0" stroke-opacity="0.3" stroke-width="1"/>
        <text x="48" y="396" fill="#f0d9b5" font-family="IBM Plex Mono, monospace" font-size="14" font-weight="500">${safeKicker}</text>
        <text x="48" y="432" fill="#ffffff" font-family="Bricolage Grotesque, sans-serif" font-size="28" font-weight="700">${line1}${line2 ? ' — ' + line2 : ''}</text>
      </svg>
    `;
  }

  if (theme === 'stella') {
    // Stella Maris College: Cathedral Road coral, deep bay teal, geometric stage arcs
    return `
      <svg class="poster-art" viewBox="0 0 640 480" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${escapeSvgText(title)} poster artwork">
        <rect width="640" height="480" fill="#0b3c49"/>
        <circle cx="510" cy="110" r="140" fill="#d97706" opacity="0.9"/>
        <path d="M0 0 L280 0 L280 310 Q140 310 0 180 Z" fill="#17596b"/>
        <path d="M360 320 A140 140 0 0 1 640 320 L640 480 L360 480 Z" fill="#c2593f" opacity="0.92"/>
        <rect x="48" y="54" width="120" height="12" fill="#f7f5f0" opacity="0.85"/>
        <rect x="48" y="78" width="68" height="12" fill="#f0c888"/>
        <circle cx="204" cy="214" r="64" fill="none" stroke="#f7f5f0" stroke-width="2" stroke-opacity="0.7"/>
        <circle cx="204" cy="214" r="24" fill="#f7f5f0"/>
        <text x="48" y="388" fill="#f5d5a3" font-family="IBM Plex Mono, monospace" font-size="14" font-weight="500">${safeKicker}</text>
        <text x="48" y="428" fill="#ffffff" font-family="Bricolage Grotesque, sans-serif" font-size="30" font-weight="700">${line1}</text>
        <text x="48" y="458" fill="#e5edf0" font-family="Bricolage Grotesque, sans-serif" font-size="22" font-weight="500">${line2}</text>
      </svg>
    `;
  }

  if (theme === 'ssn') {
    // SSN College of Engineering: crisp linen architectural grid, cobalt-teal planes, marigold node
    return `
      <svg class="poster-art" viewBox="0 0 640 480" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${escapeSvgText(title)} poster artwork">
        <rect width="640" height="480" fill="#f2efe8"/>
        <g stroke="#d6cfc2" stroke-width="1">
          <line x1="80" y1="0" x2="80" y2="480"/><line x1="160" y1="0" x2="160" y2="480"/>
          <line x1="240" y1="0" x2="240" y2="480"/><line x1="320" y1="0" x2="320" y2="480"/>
          <line x1="400" y1="0" x2="400" y2="480"/><line x1="480" y1="0" x2="480" y2="480"/>
          <line x1="560" y1="0" x2="560" y2="480"/>
          <line x1="0" y1="80" x2="640" y2="80"/><line x1="0" y1="160" x2="640" y2="160"/>
          <line x1="0" y1="240" x2="640" y2="240"/><line x1="0" y1="320" x2="640" y2="320"/>
          <line x1="0" y1="400" x2="640" y2="400"/>
        </g>
        <rect x="80" y="80" width="240" height="240" fill="#0f6a7b"/>
        <rect x="240" y="160" width="240" height="160" fill="#0b3c49"/>
        <circle cx="480" cy="160" r="80" fill="#d97706"/>
        <circle cx="160" cy="160" r="36" fill="#f7f5f0"/>
        <line x1="160" y1="160" x2="480" y2="160" stroke="#f7f5f0" stroke-width="2.5"/>
        <rect x="0" y="346" width="640" height="134" fill="#142126"/>
        <text x="48" y="388" fill="#8fd0dc" font-family="IBM Plex Mono, monospace" font-size="14" font-weight="500">${safeKicker}</text>
        <text x="48" y="426" fill="#ffffff" font-family="Bricolage Grotesque, sans-serif" font-size="29" font-weight="700">${line1}</text>
        <text x="48" y="456" fill="#d8e0e3" font-family="Bricolage Grotesque, sans-serif" font-size="21" font-weight="500">${line2}</text>
      </svg>
    `;
  }

  if (theme === 'loyola-eco') {
    // Filter coffee espresso, botanical coastal green, warm cream stripes
    return `
      <svg class="poster-art" viewBox="0 0 640 480" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${escapeSvgText(title)} poster artwork">
        <rect width="640" height="480" fill="#2c3e35"/>
        <rect x="0" y="0" width="214" height="480" fill="#3a5245"/>
        <rect x="426" y="0" width="214" height="480" fill="#1e2d26"/>
        <circle cx="320" cy="176" r="108" fill="#e6c48a"/>
        <path d="M212 176 A108 108 0 0 1 428 176 Z" fill="#b45309"/>
        <path d="M268 176 A52 52 0 0 0 372 176 Z" fill="#2c3e35"/>
        <rect x="48" y="348" width="544" height="1" fill="#e6c48a" opacity="0.45"/>
        <text x="48" y="388" fill="#f0d9ad" font-family="IBM Plex Mono, monospace" font-size="14" font-weight="500">${safeKicker}</text>
        <text x="48" y="428" fill="#ffffff" font-family="Bricolage Grotesque, sans-serif" font-size="29" font-weight="700">${line1}</text>
        <text x="48" y="458" fill="#d9e4dd" font-family="Bricolage Grotesque, sans-serif" font-size="21" font-weight="500">${line2}</text>
      </svg>
    `;
  }

  // anna-tide or custom fallback: Bay of Bengal wave bands
  return `
    <svg class="poster-art" viewBox="0 0 640 480" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${escapeSvgText(title)} poster artwork">
      <rect width="640" height="480" fill="#0d4e5e"/>
      <path d="M0 140 Q160 70 320 140 T640 140 L640 480 L0 480 Z" fill="#16697d"/>
      <path d="M0 210 Q160 150 320 210 T640 210 L640 480 L0 480 Z" fill="#228296"/>
      <path d="M0 280 Q160 225 320 280 T640 280 L640 480 L0 480 Z" fill="#0b3c49"/>
      <circle cx="496" cy="96" r="44" fill="#e8a449"/>
      <rect x="48" y="56" width="96" height="10" fill="#f7f5f0" opacity="0.75"/>
      <text x="48" y="388" fill="#c9e6ec" font-family="IBM Plex Mono, monospace" font-size="14" font-weight="500">${safeKicker}</text>
      <text x="48" y="428" fill="#ffffff" font-family="Bricolage Grotesque, sans-serif" font-size="29" font-weight="700">${line1}</text>
      <text x="48" y="458" fill="#e1eff2" font-family="Bricolage Grotesque, sans-serif" font-size="21" font-weight="500">${line2}</text>
    </svg>
  `;
}
