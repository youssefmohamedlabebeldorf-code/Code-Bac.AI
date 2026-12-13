import React from 'react';
import { useApp } from '../context/AppContext.tsx';
import { t } from '../lib/i18n.ts';
import { CodePlayground, DEFAULT_SNIPPETS } from '../components/CodePlayground.tsx';

export const PlaygroundPage: React.FC = () => {
  const { lang } = useApp();
  const labels = t(lang);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">{labels.codePlayground}</h1>
        <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
          {lang === 'ar'
            ? 'بيئة برمجية فورية تعمل دائماً من اليسار لليمين (LTR) لتجربة أكواد JavaScript و Python و HTML و CSS و C++.'
            : 'Interactive strictly-LTR sandbox supporting JavaScript, Python, HTML, CSS live preview, and C++ execution.'}
        </p>
      </div>

      <CodePlayground
        allowLanguageSwitch
        language="javascript"
        initialCode={DEFAULT_SNIPPETS.javascript}
        heightClass="h-[460px]"
      />
    </div>
  );
};
