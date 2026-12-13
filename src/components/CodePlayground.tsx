import React, { useState, useEffect } from 'react';
import { Play, RotateCcw, Copy, Check, Trash2, Terminal, Eye } from 'lucide-react';
import type { CodeLanguage } from '../types.ts';
import { useApp } from '../context/AppContext.tsx';
import { t } from '../lib/i18n.ts';

interface CodePlaygroundProps {
  initialCode?: string;
  language?: CodeLanguage;
  allowLanguageSwitch?: boolean;
  onCodeChange?: (code: string) => void;
  onCodeRun?: (code: string) => void;
  heightClass?: string;
}

export const DEFAULT_SNIPPETS: Record<CodeLanguage, string> = {
  javascript: `// Try editing and running JavaScript\nfunction factorial(n) {\n  if (n <= 1) return 1;\n  return n * factorial(n - 1);\n}\n\nfor (let i = 1; i <= 6; i++) {\n  console.log(i + "! =", factorial(i));\n}`,
  python: `# Python Educational Sandbox\ndef square(n):\n  return n * n\n\nfor i in range(1, 6):\n  print("Square of", i, "=", square(i))`,
  html: `<!DOCTYPE html>\n<html>\n<head>\n  <style>\n    body { font-family: system-ui, sans-serif; padding: 24px; background: #f8fafc; }\n    .card { background: white; padding: 20px; border-radius: 14px; border: 1px solid #e2e8f0; }\n    h1 { color: #2563eb; margin: 0 0 8px; }\n  </style>\n</head>\n<body>\n  <div class="card">\n    <h1>Hello Web!</h1>\n    <p>Edit HTML and press Run to preview live.</p>\n  </div>\n</body>\n</html>`,
  css: `/* Live CSS Sandbox — styles apply to the preview card */\nbody {\n  font-family: system-ui, sans-serif;\n  background: linear-gradient(135deg, #eff6ff, #f8fafc);\n  padding: 24px;\n  margin: 0;\n}\n.card {\n  background: #ffffff;\n  border: 1px solid #bfdbfe;\n  border-radius: 16px;\n  padding: 20px;\n  box-shadow: 0 10px 25px rgba(37, 99, 235, 0.08);\n}\n.badge {\n  display: inline-block;\n  background: #2563eb;\n  color: #fff;\n  font-size: 12px;\n  padding: 4px 10px;\n  border-radius: 999px;\n}\nh1 { color: #0f172a; margin: 12px 0 6px; font-size: 20px; }\np { color: #475569; font-size: 14px; line-height: 1.6; }\nbutton {\n  margin-top: 10px;\n  background: #0f172a;\n  color: white;\n  border: none;\n  padding: 8px 16px;\n  border-radius: 8px;\n  cursor: pointer;\n}`,
  cpp: `// C++ Educational Sandbox\n#include <iostream>\nusing namespace std;\n\nint main() {\n  cout << "Hello from C++!" << endl;\n  int sum = 0;\n  for (int i = 1; i <= 5; i++) {\n    sum += i;\n    cout << "Step " << i << " -> sum = " << sum << endl;\n  }\n  return 0;\n}`,
};

function buildCssPreviewDoc(cssCode: string): string {
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <style>${cssCode}</style>
</head>
<body>
  <div class="card">
    <span class="badge">CSS Live Preview</span>
    <h1>Style Your Interface</h1>
    <p>Edit the CSS rules on the left and click Run to watch this card, badge, typography, and button update immediately.</p>
    <ul>
      <li>Flexbox &amp; Grid Ready</li>
      <li>Colors, Shadows &amp; Spacing</li>
    </ul>
    <button type="button">Interactive Button</button>
  </div>
</body>
</html>`;
}

// Lightweight safe Python-subset evaluator for educational exercises
function runPythonEducational(source: string): { logs: string[]; error?: string } {
  const logs: string[] = [];
  const env: Record<string, any> = {};
  const funcs: Record<string, { params: string[]; body: string[] }> = {};

  const splitTopArgs = (str: string): string[] => {
    const out: string[] = [];
    let cur = '';
    let depth = 0;
    let quote: string | null = null;
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (quote) {
        cur += ch;
        if (ch === quote && str[i - 1] !== '\\') quote = null;
      } else {
        if (ch === '"' || ch === "'") quote = ch;
        else if (ch === '(' || ch === '[' || ch === '{') depth++;
        else if (ch === ')' || ch === ']' || ch === '}') depth--;
        if (ch === ',' && depth === 0) {
          out.push(cur.trim());
          cur = '';
        } else {
          cur += ch;
        }
      }
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  };

  const getIndent = (line: string) => line.match(/^(\s*)/)?.[1].length || 0;

  const evalExpr = (expr: string, localEnv: Record<string, any>): any => {
    const trimmed = expr.trim();
    if (!trimmed) return undefined;

    const rangeMatch = trimmed.match(/^range\((.+)\)$/);
    if (rangeMatch) {
      const args = rangeMatch[1].split(',').map((a) => Number(evalExpr(a, localEnv)));
      const start = args.length > 1 ? args[0] : 0;
      const stop = args.length > 1 ? args[1] : args[0];
      const step = args.length > 2 ? args[2] : 1;
      const arr: number[] = [];
      for (let i = start; step > 0 ? i < stop : i > stop; i += step) arr.push(i);
      return arr;
    }

    const lenM = trimmed.match(/^len\((.+)\)$/);
    if (lenM) return evalExpr(lenM[1], localEnv)?.length ?? 0;
    const sumM = trimmed.match(/^sum\((.+)\)$/);
    if (sumM) {
      const v = evalExpr(sumM[1], localEnv);
      return Array.isArray(v) ? v.reduce((a, b) => a + Number(b), 0) : 0;
    }
    const maxM = trimmed.match(/^max\((.+)\)$/);
    if (maxM) {
      const v = evalExpr(maxM[1], localEnv);
      return Array.isArray(v) ? Math.max(...v) : v;
    }
    const minM = trimmed.match(/^min\((.+)\)$/);
    if (minM) {
      const v = evalExpr(minM[1], localEnv);
      return Array.isArray(v) ? Math.min(...v) : v;
    }

    const fnCall = trimmed.match(/^([a-zA-Z_]\w*)\((.*)\)$/);
    if (fnCall && funcs[fnCall[1]]) {
      const fn = funcs[fnCall[1]];
      const args = fnCall[2].trim() ? splitTopArgs(fnCall[2]).map((a) => evalExpr(a, localEnv)) : [];
      const childEnv = { ...localEnv };
      fn.params.forEach((p, idx) => {
        childEnv[p] = args[idx];
      });
      const res = execBlock(fn.body, childEnv);
      if (res.returned) return res.returnValue;
      return undefined;
    }

    const jsSafe = trimmed
      .replace(/\bTrue\b/g, 'true')
      .replace(/\bFalse\b/g, 'false')
      .replace(/\bNone\b/g, 'null')
      .replace(/\band\b/g, '&&')
      .replace(/\bor\b/g, '||')
      .replace(/\bnot\s+/g, '!')
      .replace(/\/\//g, '/*div*/');

    if (/\b(window|document|fetch|eval|Function|globalThis|process|import|require)\b/.test(jsSafe)) {
      throw new Error('Restricted identifier in educational sandbox');
    }

    const keys = Object.keys(localEnv);
    const vals = keys.map((k) => localEnv[k]);
    const evaluator = new Function(...keys, `"use strict"; return (${jsSafe});`);
    return evaluator(...vals);
  };

  const execBlock = (lines: string[], localEnv: Record<string, any>): { returned?: boolean; returnValue?: any } => {
    let i = 0;
    let guard = 0;
    while (i < lines.length) {
      if (++guard > 2000) throw new Error('Execution limit reached (infinite loop guard)');
      const raw = lines[i];
      const line = raw.trim();
      if (!line || line.startsWith('#')) {
        i++;
        continue;
      }

      const baseIndent = getIndent(raw);

      if (line.startsWith('def ')) {
        const m = line.match(/^def\s+([a-zA-Z_]\w*)\((.*)\):$/);
        if (!m) throw new Error(`SyntaxError in def: ${line}`);
        const body: string[] = [];
        i++;
        while (i < lines.length && (!lines[i].trim() || getIndent(lines[i]) > baseIndent)) {
          body.push(lines[i]);
          i++;
        }
        funcs[m[1]] = {
          params: m[2].split(',').map((p) => p.trim()).filter(Boolean),
          body,
        };
        continue;
      }

      if (line.startsWith('return ')) {
        return { returned: true, returnValue: evalExpr(line.slice(7), localEnv) };
      }

      if (line.startsWith('print(') && line.endsWith(')')) {
        const inner = line.slice(6, -1);
        const args = inner.trim() ? splitTopArgs(inner).map((a) => evalExpr(a, localEnv)) : [];
        logs.push(args.map((v) => (typeof v === 'object' ? JSON.stringify(v) : String(v))).join(' '));
        i++;
        continue;
      }

      if (line.startsWith('for ')) {
        const m = line.match(/^for\s+([a-zA-Z_]\w*)\s+in\s+(.+):$/);
        if (!m) throw new Error(`SyntaxError in for loop: ${line}`);
        const iterable = evalExpr(m[2], localEnv);
        const body: string[] = [];
        i++;
        while (i < lines.length && (!lines[i].trim() || getIndent(lines[i]) > baseIndent)) {
          body.push(lines[i]);
          i++;
        }
        if (Array.isArray(iterable)) {
          for (const item of iterable) {
            localEnv[m[1]] = item;
            const res = execBlock(body, localEnv);
            if (res.returned) return res;
          }
        }
        continue;
      }

      if (line.startsWith('while ')) {
        const m = line.match(/^while\s+(.+):$/);
        if (!m) throw new Error(`SyntaxError in while loop: ${line}`);
        const body: string[] = [];
        i++;
        while (i < lines.length && (!lines[i].trim() || getIndent(lines[i]) > baseIndent)) {
          body.push(lines[i]);
          i++;
        }
        let wGuard = 0;
        while (evalExpr(m[1], localEnv)) {
          if (++wGuard > 500) throw new Error('While loop exceeded 500 iterations');
          const res = execBlock(body, localEnv);
          if (res.returned) return res;
        }
        continue;
      }

      if (line.startsWith('if ')) {
        const branches: { cond: string | null; body: string[] }[] = [];
        const cond = line.slice(3, -1).trim();
        const body: string[] = [];
        i++;
        while (i < lines.length && (!lines[i].trim() || getIndent(lines[i]) > baseIndent)) {
          body.push(lines[i]);
          i++;
        }
        branches.push({ cond, body });

        while (i < lines.length && getIndent(lines[i]) === baseIndent) {
          const nextTrim = lines[i].trim();
          if (nextTrim.startsWith('elif ') && nextTrim.endsWith(':')) {
            const eCond = nextTrim.slice(5, -1).trim();
            const eBody: string[] = [];
            i++;
            while (i < lines.length && (!lines[i].trim() || getIndent(lines[i]) > baseIndent)) {
              eBody.push(lines[i]);
              i++;
            }
            branches.push({ cond: eCond, body: eBody });
          } else if (nextTrim === 'else:') {
            const eBody: string[] = [];
            i++;
            while (i < lines.length && (!lines[i].trim() || getIndent(lines[i]) > baseIndent)) {
              eBody.push(lines[i]);
              i++;
            }
            branches.push({ cond: null, body: eBody });
            break;
          } else {
            break;
          }
        }

        for (const br of branches) {
          if (br.cond === null || evalExpr(br.cond, localEnv)) {
            const res = execBlock(br.body, localEnv);
            if (res.returned) return res;
            break;
          }
        }
        continue;
      }

      const assignMatch = line.match(/^([a-zA-Z_]\w*)\s*([+\-*/]?=)\s*(.+)$/);
      if (assignMatch && !line.includes('==')) {
        const [, varName, op, rhs] = assignMatch;
        const val = evalExpr(rhs, localEnv);
        if (op === '=') localEnv[varName] = val;
        else if (op === '+=') localEnv[varName] += val;
        else if (op === '-=') localEnv[varName] -= val;
        else if (op === '*=') localEnv[varName] *= val;
        else if (op === '/=') localEnv[varName] /= val;
        i++;
        continue;
      }

      evalExpr(line, localEnv);
      i++;
    }
    return {};
  };

  try {
    execBlock(source.split('\n'), env);
    return { logs };
  } catch (err: any) {
    return { logs, error: err?.message || String(err) };
  }
}

// Lightweight safe C++ educational sandbox (supports #include, cout, vars, arrays/vectors, functions, if/else, for/while)
function runCppEducational(source: string): { logs: string[]; exitCode?: number; error?: string } {
  const logs: string[] = [];
  let lineBuffer = '';

  try {
    // Strip comments and preprocessor directives while preserving newlines inside string literals
    const stripped = source
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split('\n')
      .map((line) => {
        const trimmed = line.trim();
        if (trimmed.startsWith('#') || trimmed.startsWith('using namespace')) return '';
        let inStr = false;
        let quote = '';
        let out = '';
        for (let i = 0; i < line.length; i++) {
          const ch = line[i];
          if (inStr) {
            out += ch;
            if (ch === quote && line[i - 1] !== '\\') inStr = false;
          } else {
            if (ch === '"' || ch === "'") {
              inStr = true;
              quote = ch;
              out += ch;
            } else if (ch === '/' && line[i + 1] === '/') {
              break;
            } else {
              out += ch;
            }
          }
        }
        return out;
      })
      .join('\n');

    if (/\b(window|document|fetch|eval|Function|globalThis|process|import|require)\b/.test(stripped)) {
      throw new Error('Restricted identifier in C++ educational sandbox');
    }

    // Rewrite C++ constructs into a controlled JS function body
    // 1) Normalize `cout << a << b << endl;` calls
    const splitShiftTokens = (expr: string): string[] => {
      const parts: string[] = [];
      let cur = '';
      let depth = 0;
      let quote: string | null = null;
      for (let i = 0; i < expr.length; i++) {
        const ch = expr[i];
        if (quote) {
          cur += ch;
          if (ch === quote && expr[i - 1] !== '\\') quote = null;
        } else {
          if (ch === '"' || ch === "'") {
            quote = ch;
            cur += ch;
          } else if (ch === '(' || ch === '[') {
            depth++;
            cur += ch;
          } else if (ch === ')' || ch === ']') {
            depth--;
            cur += ch;
          } else if (ch === '<' && expr[i + 1] === '<' && depth === 0) {
            parts.push(cur.trim());
            cur = '';
            i++;
          } else {
            cur += ch;
          }
        }
      }
      if (cur.trim()) parts.push(cur.trim());
      return parts;
    };

    const emitCout = (rawArgList: string): string => {
      const parts = splitShiftTokens(rawArgList).map((p) => {
        if (p === 'endl' || p === 'std::endl') return `'\\n'`;
        return p;
      });
      return `__cppPrint(${parts.join(', ')});`;
    };

    // Transpile cout statements (outside strings)
    let jsCode = '';
    let i = 0;
    let inQuote: string | null = null;
    while (i < stripped.length) {
      const ch = stripped[i];
      if (inQuote) {
        jsCode += ch;
        if (ch === inQuote && stripped[i - 1] !== '\\') inQuote = null;
        i++;
        continue;
      }
      if (ch === '"' || ch === "'") {
        inQuote = ch;
        jsCode += ch;
        i++;
        continue;
      }
      if (/^(std::)?cout\b/.test(stripped.slice(i))) {
        const prefixLen = stripped.slice(i).startsWith('std::') ? 9 : 4;
        let j = i + prefixLen;
        let q: string | null = null;
        while (j < stripped.length) {
          const c = stripped[j];
          if (q) {
            if (c === q && stripped[j - 1] !== '\\') q = null;
          } else {
            if (c === '"' || c === "'") q = c;
            else if (c === ';') break;
          }
          j++;
        }
        const stmtBody = stripped.slice(i + prefixLen, j).replace(/^\s*<<\s*/, '');
        jsCode += emitCout(stmtBody);
        i = j + 1;
        continue;
      }
      jsCode += ch;
      i++;
    }

    // Replace C++ types & array initializers safely
    const cppTypeRegex =
      /\b(?:const\s+)?(?:unsigned\s+|signed\s+)?(?:long\s+long|long\s+double|int|long|short|float|double|char|bool|string|std::string|auto)\b/g;

    // Function definitions: `type name(type a, type b) {` -> `function name(a, b) {`
    jsCode = jsCode.replace(
      /\b(?:void|int|long\s+long|long|double|float|bool|char|string|std::string|auto)\s+([a-zA-Z_]\w*)\s*\(([^)]*)\)\s*\{/g,
      (_m, fnName, params) => {
        const cleanParams = String(params || '')
          .split(',')
          .map((p) =>
            p
              .replace(cppTypeRegex, '')
              .replace(/&/g, '')
              .trim()
          )
          .filter(Boolean)
          .join(', ');
        return `function ${fnName}(${cleanParams}) {`;
      }
    );

    // Array & vector declarations: `int arr[] = {1, 2, 3};` / `vector<int> v = {1, 2};`
    jsCode = jsCode
      .replace(/\b(?:std::)?vector\s*<[^>]+>\s+([a-zA-Z_]\w*)\s*=\s*\{([^}]*)\}/g, 'let $1 = [$2]')
      .replace(
        /\b(?:int|long|double|float|char|bool|string|std::string)\s+([a-zA-Z_]\w*)\s*\[\s*\d*\s*\]\s*=\s*\{([^}]*)\}/g,
        'let $1 = [$2]'
      )
      .replace(/\b(?:int|long|double|float|char|bool|string)\s+([a-zA-Z_]\w*)\s*\[(\d+)\]\s*;/g, 'let $1 = new Array($2).fill(0);');

    // Variable declarations (including inside `for (int i = 0; ...)`)
    jsCode = jsCode
      .replace(/\b(?:const\s+)?(?:unsigned\s+)?(?:long\s+long|int|long|short|float|double|char|bool|string|std::string|auto)\s+(?=[a-zA-Z_])/g, 'let ')
      .replace(/\.push_back\(/g, '.push(')
      .replace(/\.size\(\)/g, '.length')
      .replace(/\.length\(\)/g, '.length');

    // Guard loops against infinite loops
    let guardCounter = 0;
    const __guard = () => {
      if (++guardCounter > 5000) {
        throw new Error('Execution limit reached (infinite loop guard)');
      }
    };

    const __cppPrint = (...vals: any[]) => {
      for (const v of vals) {
        const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
        lineBuffer += s;
        if (lineBuffer.includes('\n')) {
          const split = lineBuffer.split('\n');
          while (split.length > 1) {
            logs.push(split.shift()!);
          }
          lineBuffer = split[0];
        }
      }
    };

    // Inject loop guard into `for(...) {` and `while(...) {` safely even with nested parens like v.size()
    const injectLoopGuard = (src: string): string => {
      let result = '';
      let k = 0;
      let qChar: string | null = null;
      while (k < src.length) {
        const c = src[k];
        if (qChar) {
          result += c;
          if (c === qChar && src[k - 1] !== '\\') qChar = null;
          k++;
          continue;
        }
        if (c === '"' || c === "'") {
          qChar = c;
          result += c;
          k++;
          continue;
        }
        const slice = src.slice(k);
        const loopMatch = slice.match(/^(?:for|while)\s*\(/);
        if (loopMatch && (k === 0 || !/[a-zA-Z0-9_$]/.test(src[k - 1]))) {
          const openParenIdx = k + loopMatch[0].length - 1;
          let depth = 0;
          let p = openParenIdx;
          let innerQ: string | null = null;
          while (p < src.length) {
            const pc = src[p];
            if (innerQ) {
              if (pc === innerQ && src[p - 1] !== '\\') innerQ = null;
            } else {
              if (pc === '"' || pc === "'") innerQ = pc;
              else if (pc === '(') depth++;
              else if (pc === ')') {
                depth--;
                if (depth === 0) break;
              }
            }
            p++;
          }
          if (depth === 0) {
            let afterParen = p + 1;
            while (afterParen < src.length && /\s/.test(src[afterParen])) afterParen++;
            if (src[afterParen] === '{') {
              result += src.slice(k, afterParen + 1) + ' __guard();';
              k = afterParen + 1;
              continue;
            }
          }
        }
        result += c;
        k++;
      }
      return result;
    };

    const guardedJs = injectLoopGuard(jsCode);

    const wrapped = `"use strict";
      const sqrt = Math.sqrt, pow = Math.pow, abs = Math.abs, max = Math.max, min = Math.min, floor = Math.floor, ceil = Math.ceil, round = Math.round;
      ${guardedJs}
      if (typeof main === 'function') { return main(); }
      return 0;
    `;

    const runner = new Function('__cppPrint', '__guard', wrapped);
    const exitCode = runner(__cppPrint, __guard);
    if (lineBuffer.length > 0) logs.push(lineBuffer);
    return { logs, exitCode: typeof exitCode === 'number' ? exitCode : 0 };
  } catch (err: any) {
    if (lineBuffer.length > 0) logs.push(lineBuffer);
    return { logs, error: err?.message || String(err) };
  }
}

const LANG_LABELS: Record<CodeLanguage, string> = {
  javascript: 'JS',
  python: 'PYTHON',
  html: 'HTML',
  css: 'CSS',
  cpp: 'C++',
};

export const CodePlayground: React.FC<CodePlaygroundProps> = ({
  initialCode = '',
  language = 'javascript',
  allowLanguageSwitch = false,
  onCodeChange,
  onCodeRun,
  heightClass = 'h-80',
}) => {
  const { lang } = useApp();
  const labels = t(lang);

  const [activeLang, setActiveLang] = useState<CodeLanguage>(language);
  const [code, setCode] = useState(initialCode);
  const [outputLines, setOutputLines] = useState<{ kind: 'log' | 'err' | 'info'; text: string }[]>([]);
  const [htmlPreview, setHtmlPreview] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const isVisualPreview = activeLang === 'html' || activeLang === 'css';

  useEffect(() => {
    setActiveLang(language);
  }, [language]);

  useEffect(() => {
    setCode(initialCode);
    if (language === 'html') {
      setHtmlPreview(initialCode);
    } else if (language === 'css') {
      setHtmlPreview(buildCssPreviewDoc(initialCode));
    } else {
      setOutputLines([]);
    }
  }, [initialCode, language]);

  const handleChange = (next: string) => {
    setCode(next);
    onCodeChange?.(next);
  };

  const handleSwitchLanguage = (nextLang: CodeLanguage) => {
    const trimmed = code.trim();
    const isUsingDefault =
      !trimmed || Object.values(DEFAULT_SNIPPETS).some((snippet) => snippet.trim() === trimmed);
    setActiveLang(nextLang);
    setOutputLines([]);
    if (isUsingDefault) {
      const nextSnippet = DEFAULT_SNIPPETS[nextLang];
      setCode(nextSnippet);
      onCodeChange?.(nextSnippet);
      if (nextLang === 'html') setHtmlPreview(nextSnippet);
      else if (nextLang === 'css') setHtmlPreview(buildCssPreviewDoc(nextSnippet));
    } else {
      if (nextLang === 'html') setHtmlPreview(code);
      else if (nextLang === 'css') setHtmlPreview(buildCssPreviewDoc(code));
    }
  };

  const handleRun = () => {
    onCodeRun?.(code);
    if (activeLang === 'html') {
      setHtmlPreview(code);
      return;
    }

    if (activeLang === 'css') {
      setHtmlPreview(buildCssPreviewDoc(code));
      return;
    }

    if (activeLang === 'python') {
      const start = performance.now();
      const res = runPythonEducational(code);
      const elapsed = (performance.now() - start).toFixed(1);
      const lines: { kind: 'log' | 'err' | 'info'; text: string }[] = res.logs.map((text) => ({
        kind: 'log',
        text,
      }));
      if (res.error) {
        lines.push({ kind: 'err', text: `Error: ${res.error}` });
      }
      lines.push({ kind: 'info', text: `Executed in ${elapsed} ms (Python Sandbox)` });
      setOutputLines(lines);
      return;
    }

    if (activeLang === 'cpp') {
      const start = performance.now();
      const res = runCppEducational(code);
      const elapsed = (performance.now() - start).toFixed(1);
      const lines: { kind: 'log' | 'err' | 'info'; text: string }[] = res.logs.map((text) => ({
        kind: 'log',
        text,
      }));
      if (res.error) {
        lines.push({ kind: 'err', text: `Compile/Runtime Error: ${res.error}` });
      } else {
        lines.push({ kind: 'info', text: `Program exited with code ${res.exitCode ?? 0} in ${elapsed} ms (C++ Sandbox)` });
      }
      setOutputLines(lines);
      return;
    }

    // JavaScript sandbox execution
    const logs: { kind: 'log' | 'err' | 'info'; text: string }[] = [];
    const fakeConsole = {
      log: (...args: any[]) =>
        logs.push({
          kind: 'log',
          text: args.map((a) => (typeof a === 'object' ? JSON.stringify(a, null, 2) : String(a))).join(' '),
        }),
      error: (...args: any[]) =>
        logs.push({
          kind: 'err',
          text: args.map((a) => String(a)).join(' '),
        }),
      warn: (...args: any[]) =>
        logs.push({
          kind: 'info',
          text: args.map((a) => String(a)).join(' '),
        }),
    };

    const start = performance.now();
    try {
      const fn = new Function('console', `"use strict";\n${code}`);
      const ret = fn(fakeConsole);
      if (ret !== undefined) {
        logs.push({ kind: 'info', text: `Return: ${typeof ret === 'object' ? JSON.stringify(ret) : String(ret)}` });
      }
    } catch (err: any) {
      logs.push({ kind: 'err', text: `${err?.name || 'Error'}: ${err?.message || String(err)}` });
    }
    const elapsed = (performance.now() - start).toFixed(1);
    logs.push({ kind: 'info', text: `Executed in ${elapsed} ms (JavaScript)` });
    setOutputLines(logs);
  };

  const handleReset = () => {
    const resetVal = allowLanguageSwitch ? DEFAULT_SNIPPETS[activeLang] : initialCode;
    setCode(resetVal);
    onCodeChange?.(resetVal);
    setOutputLines([]);
    if (activeLang === 'html') setHtmlPreview(resetVal);
    if (activeLang === 'css') setHtmlPreview(buildCssPreviewDoc(resetVal));
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const target = e.currentTarget;
      const start = target.selectionStart;
      const end = target.selectionEnd;
      const next = code.substring(0, start) + '  ' + code.substring(end);
      handleChange(next);
      requestAnimationFrame(() => {
        target.selectionStart = target.selectionEnd = start + 2;
      });
    }
  };

  const lineCount = Math.max(1, code.split('\n').length);

  return (
    <div dir="ltr" className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-950 text-slate-100 overflow-hidden shadow-sm">
      {/* Toolbar (always LTR for code ergonomics) */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 bg-slate-900 border-b border-slate-800">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs font-mono font-semibold text-slate-300 uppercase tracking-wider">
            {LANG_LABELS[activeLang] || activeLang}
          </span>
          {allowLanguageSwitch && (
            <div className="flex flex-wrap items-center gap-1 bg-slate-800 p-0.5 rounded-lg">
              {(['javascript', 'python', 'html', 'css', 'cpp'] as CodeLanguage[]).map((l) => (
                <button
                  key={l}
                  type="button"
                  onClick={() => handleSwitchLanguage(l)}
                  className={`px-2.5 py-1 text-xs font-mono rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    activeLang === l
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {LANG_LABELS[l]}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? labels.copied : labels.copyCode}</span>
          </button>
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{labels.resetCode}</span>
          </button>
          <button
            type="button"
            onClick={handleRun}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-500 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>{labels.runCode}</span>
          </button>
        </div>
      </div>

      {/* Editor + Output split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-800">
        {/* Code Editor strictly LTR */}
        <div className={`lg:col-span-7 flex bg-slate-950 ${heightClass} overflow-auto`}>
          <div className="select-none py-3 px-3 text-end text-xs font-mono text-slate-600 bg-slate-950 border-r border-slate-900 leading-6 tabular-nums">
            {Array.from({ length: lineCount }, (_, idx) => (
              <div key={idx}>{idx + 1}</div>
            ))}
          </div>
          <textarea
            dir="ltr"
            spellCheck={false}
            value={code}
            onChange={(e) => handleChange(e.target.value)}
            onKeyDown={handleKeyDown}
            className="code-editor flex-1 w-full h-full p-3 bg-transparent text-slate-100 font-mono text-[13px] leading-6 focus:outline-none resize-none"
            placeholder="// Write your code here..."
          />
        </div>

        {/* Output / Preview strictly LTR */}
        <div className={`lg:col-span-5 flex flex-col bg-slate-900/60 ${heightClass}`}>
          <div className="flex items-center justify-between px-3 py-2 border-b border-slate-800 text-xs font-medium text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              {isVisualPreview ? <Eye className="w-3.5 h-3.5" /> : <Terminal className="w-3.5 h-3.5" />}
              {isVisualPreview ? labels.livePreview : labels.outputConsole}
            </span>
            {!isVisualPreview && outputLines.length > 0 && (
              <button
                type="button"
                onClick={() => setOutputLines([])}
                className="text-slate-500 hover:text-slate-300 transition-colors cursor-pointer"
                title="Clear"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {isVisualPreview ? (
            <iframe
              title={activeLang === 'css' ? 'Live CSS Preview' : 'Live HTML Preview'}
              sandbox="allow-scripts"
              srcDoc={htmlPreview}
              className="flex-1 w-full bg-white border-0"
            />
          ) : (
            <div className="flex-1 p-3 overflow-auto font-mono text-xs space-y-1.5 leading-5">
              {outputLines.length === 0 ? (
                <div className="text-slate-500 italic">Click &quot;{labels.runCode}&quot; to execute code...</div>
              ) : (
                outputLines.map((line, i) => (
                  <div
                    key={i}
                    className={
                      line.kind === 'err'
                        ? 'text-rose-400 whitespace-pre-wrap'
                        : line.kind === 'info'
                          ? 'text-slate-500 border-t border-slate-800/70 pt-1 mt-1'
                          : 'text-emerald-300 whitespace-pre-wrap'
                    }
                  >
                    {line.kind === 'log' ? `> ${line.text}` : line.text}
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
