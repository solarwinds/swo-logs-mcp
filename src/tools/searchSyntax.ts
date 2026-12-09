import type { McpServer } from '@modelcontextprotocol/server';
import { GET_SEARCH_SYNTAX_DESCRIPTION } from '../guidance/instructions.js';
import { SEARCH_SYNTAX_MD } from '../guidance/searchSyntax.js';

export const SEARCH_SYNTAX_URI = 'swo-logs://search-syntax';

export function registerSearchSyntax(server: McpServer): void {
  server.registerTool(
    'get_search_syntax',
    {
      title: 'Get search syntax',
      description: GET_SEARCH_SYNTAX_DESCRIPTION,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () => ({ content: [{ type: 'text', text: SEARCH_SYNTAX_MD }] })
  );
  server.registerResource(
    'search-syntax',
    SEARCH_SYNTAX_URI,
    {
      title: 'SWO Logs search syntax',
      description:
        'SWO Logs search syntax guide: operators, quoting, attributes, JSON fields, examples, and API limits.',
      mimeType: 'text/markdown',
    },
    uri => ({ contents: [{ uri: uri.href, mimeType: 'text/markdown', text: SEARCH_SYNTAX_MD }] })
  );
}
