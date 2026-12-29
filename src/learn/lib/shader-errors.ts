export interface ShaderError {
  /** 1-based line in the source you wrote, or 0 if the driver gave no line */
  line: number;
  message: string;
}

/**
 * Parse a WebGL info log into per-line errors.
 * Drivers format lines like "ERROR: 0:12: 'foo' : undeclared identifier".
 */
export function parseShaderLog(log: string, lineOffset = 0): ShaderError[] {
  const errors: ShaderError[] = [];
  for (const raw of log.split('\n')) {
    const text = raw.trim().replace(/\0/g, '');
    if (!text) continue;
    const m = text.match(/^(?:ERROR|WARNING):\s*\d+:(\d+):\s*(.*)$/);
    if (m) {
      errors.push({ line: Math.max(0, Number(m[1]) - lineOffset), message: m[2] });
    } else if (!/^(?:ERROR|WARNING):\s*\d+\s+compilation errors?/i.test(text)) {
      errors.push({ line: 0, message: text.replace(/^ERROR:\s*/, '') });
    }
  }
  return errors;
}
