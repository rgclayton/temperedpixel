import { describe, expect, test } from 'vitest';
import { parseShaderLog } from './shader-errors';

describe('parseShaderLog', () => {
  test('parses line numbers and messages', () => {
    const log = "ERROR: 0:12: 'foo' : undeclared identifier\nERROR: 0:14: '' : syntax error\n";
    expect(parseShaderLog(log)).toEqual([
      { line: 12, message: "'foo' : undeclared identifier" },
      { line: 14, message: "'' : syntax error" },
    ]);
  });

  test('applies a line offset for injected header lines', () => {
    expect(parseShaderLog('ERROR: 0:5: bad', 2)[0].line).toBe(3);
  });

  test('drops the summary line and keeps lineless errors', () => {
    const log = 'ERROR: 0:3: x\nERROR: 2 compilation errors.  No code generated.\nERROR: Missing main()\0';
    expect(parseShaderLog(log)).toEqual([
      { line: 3, message: 'x' },
      { line: 0, message: 'Missing main()' },
    ]);
  });
});
