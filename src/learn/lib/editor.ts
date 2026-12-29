import { EditorView, basicSetup } from 'codemirror';
import { cpp } from '@codemirror/lang-cpp';
import { oneDark } from '@codemirror/theme-one-dark';
import { setDiagnostics, type Diagnostic } from '@codemirror/lint';
import type { ShaderError } from './shader-errors';

export interface ShaderEditor {
  view: EditorView;
  source(): string;
  showErrors(errors: ShaderError[]): void;
  reset(): void;
}

interface Options {
  initial: string;
  /** localStorage key so your edits survive a reload */
  storageKey: string;
  onChange(source: string): void;
  delay?: number;
}

/** GLSL editor (C++ highlighting is close enough) that recompiles as you type. */
export function createShaderEditor(parent: HTMLElement, { initial, storageKey, onChange, delay = 250 }: Options): ShaderEditor {
  let timer = 0;
  const saved = localStorage.getItem(storageKey);

  const view = new EditorView({
    parent,
    doc: saved ?? initial,
    extensions: [
      basicSetup,
      cpp(),
      oneDark,
      EditorView.lineWrapping,
      EditorView.updateListener.of((update) => {
        if (!update.docChanged) return;
        clearTimeout(timer);
        timer = window.setTimeout(() => {
          const src = update.state.doc.toString();
          if (src === initial) localStorage.removeItem(storageKey);
          else localStorage.setItem(storageKey, src);
          onChange(src);
        }, delay);
      }),
    ],
  });

  const source = () => view.state.doc.toString();

  return {
    view,
    source,
    showErrors(errors) {
      const doc = view.state.doc;
      const diagnostics: Diagnostic[] = errors.map((e) => {
        const line = doc.line(Math.min(Math.max(e.line, 1), doc.lines));
        return { from: line.from, to: line.to, severity: 'error', message: e.message };
      });
      view.dispatch(setDiagnostics(view.state, diagnostics));
    },
    reset() {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: initial } });
    },
  };
}
