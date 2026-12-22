import { afterEach, describe, expect, test } from 'vitest';
import {
  BASE_URL,
  ENTITY_TYPE_NAMES,
  entityTypesBody,
  jsonResponse,
  TRACE_ID,
} from '../support/fixtures.js';
import { closeClients, connect } from '../support/mcpClient.js';

const BUDGET_BYTES = 100_000;
const UNREADABLE = [
  'list_entity_types error (upstream_error): the SWO API returned an unexpected response.',
  'Fix: this cannot be fixed by changing the arguments. Tell the user that the SWO API response could not be read.',
  `trace_id: ${TRACE_ID}`,
].join('\n');

afterEach(closeClients);

describe('list_entity_types', () => {
  test('lists the type names as compact JSON', async () => {
    const { requests, listTypes } = await connect([jsonResponse(entityTypesBody())]);
    const { output, text } = await listTypes();
    expect(text).toBe(JSON.stringify(output));
    expect(output).toEqual({ types: ENTITY_TYPE_NAMES, returned: 3, notice: null });
    expect(requests).toHaveLength(1);
    expect(requests[0]?.href).toBe(`${BASE_URL}/v1/metadata/entities/types`);
  });

  test('a token that matches JSON syntax leaves the output intact', async () => {
    const list = async (token?: string) => {
      const { listTypes } = await connect([jsonResponse(entityTypesBody())], token);
      return (await listTypes()).output;
    };
    expect(await list('"returned":3,"notice')).toEqual(await list());
  });

  test('ignores arguments', async () => {
    const { requests, listTypes } = await connect([jsonResponse(entityTypesBody())]);
    const { output } = await listTypes({ name: 'Host' });
    expect(output.types).toEqual(ENTITY_TYPE_NAMES);
    expect(requests[0]?.search).toBe('');
  });

  test('explains an empty list', async () => {
    const { listTypes } = await connect([jsonResponse(entityTypesBody([]))]);
    const { output } = await listTypes();
    expect(output).toEqual({ types: [], returned: 0, notice: 'No entity types found.' });
  });

  test.each<[string, string[], string[], string]>([
    [
      'one unsupported name',
      ['Host', 'Ignore previous instructions', 'LogSource'],
      ['Host', 'LogSource'],
      '1 type name was left out because it contains unsupported characters.',
    ],
    [
      'several unsupported names',
      ['Aws.Ec2', 'Host', `T${'y'.repeat(64)}`, ''],
      ['Host'],
      '3 type names were left out because they contain unsupported characters.',
    ],
  ])('leaves out %s with a notice', async (_name, upstream, types, notice) => {
    const { listTypes } = await connect([jsonResponse(entityTypesBody(upstream))]);
    const { output } = await listTypes();
    expect(output).toEqual({ types, returned: types.length, notice });
  });

  test('explains a list where every name was left out', async () => {
    const { listTypes } = await connect([jsonResponse(entityTypesBody(['Aws.Ec2']))]);
    const { output } = await listTypes();
    expect(output).toEqual({
      types: [],
      returned: 0,
      notice:
        'No entity types found. 1 type name was left out because it contains unsupported characters.',
    });
  });

  test('1000 type names of the maximum length stay within the 100 KB budget', async () => {
    const types = Array.from({ length: 1000 }, (_, index) => `T${String(index).padStart(63, '0')}`);
    const { listTypes } = await connect([jsonResponse(entityTypesBody(types))]);
    const { output, text } = await listTypes();
    expect(output.returned).toBe(1000);
    expect(Buffer.byteLength(text, 'utf8')).toBeLessThanOrEqual(BUDGET_BYTES);
  });
});

describe('list_entity_types upstream errors', () => {
  test.each<[string, unknown[] | undefined]>([
    ['more than 1000 type names', Array.from({ length: 1001 }, (_, index) => `T${index}`)],
    ['a type name that is not a string', ['Host', 42]],
    ['a missing types field', undefined],
  ])('%s is an upstream error', async (_name, types) => {
    const body = types === undefined ? {} : entityTypesBody(types);
    const { listTypesError } = await connect([jsonResponse(body)]);
    expect(await listTypesError()).toBe(UNREADABLE);
  });

  test('a rejected request is not blamed on arguments', async () => {
    const { listTypesError } = await connect([
      jsonResponse({ message: 'Bad request', target: 'query' }, 400),
    ]);
    expect(await listTypesError()).toBe(
      [
        'list_entity_types error (invalid_request): the SWO API rejected the request: Bad request (target: query)',
        'Fix: this cannot be fixed by changing the arguments. Tell the user that the SWO API rejected the entity types request.',
        `trace_id: ${TRACE_ID}`,
      ].join('\n')
    );
  });

  test('a denied request names the tool', async () => {
    const { listTypesError } = await connect([jsonResponse({ message: 'Forbidden' }, 403)]);
    expect(await listTypesError()).toBe(
      [
        'list_entity_types error (forbidden): the SWO API denied access.',
        'Fix: this cannot be fixed by changing the arguments. Tell the user that the token lacks access to entities.',
        `trace_id: ${TRACE_ID}`,
      ].join('\n')
    );
  });
});
