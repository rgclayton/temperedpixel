import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';

// Plain-text site summary for AI assistants (llmstxt.org), built from content
export const GET: APIRoute = async ({ site }) => {
  const url = (path: string) => new URL(path, site).href;
  const projects = (await getCollection('projects', (p) => !p.data.placeholder))
    .sort((a, b) => a.data.order - b.data.order);

  const body = `# TemperedPixel

> Portfolio of Ryan Clayton, a senior front-end engineer at Adobe working in platform engineering, design systems, and making complex tools understandable for the people who use them.

## Pages

- [Work](${url('/')}): selected engineering and design projects
- [About](${url('/about/')}): background, experience, and contact
- [Studio](${url('/studio/')}): experiments, talks, and demos

## Projects

${projects.map((p) => `- [${p.data.title}](${url(`/work/${p.id}/`)}) (${p.data.year}): ${p.data.summary}`).join('\n')}

## Profiles

- [GitHub](https://github.com/rgclayton)
- [LinkedIn](https://www.linkedin.com/in/ryan-c-7613892)
`;
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
