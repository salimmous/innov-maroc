import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'INNOV MAROC Business OS',
    short_name: 'INNOV MAROC',
    description:
      'Plateforme centralisee CRM, Formation Professionnelle, Finance B2B, Outlook, WhatsApp et Agents IA pour INNOV MAROC Casablanca.',
    start_url: '/overview',
    display: 'standalone',
    background_color: '#f8fafc',
    theme_color: '#0b4f6c',
    icons: [
      {
        src: '/icon.svg',
        sizes: 'any',
        type: 'image/svg+xml',
      },
    ],
  };
}
