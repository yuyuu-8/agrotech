import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PredictionForm } from './components/PredictionForm';
import { ResultView } from './components/ResultView';
import { useFertilizerPrediction } from './hooks/useFertilizerPrediction';
import { type Place, REFERENCE } from './nitrogen/api';
import { ComparePage } from './nitrogen/ComparePage';
import { NitrogenPage } from './nitrogen/NitrogenPage';
import { useNitrogenStatus } from './nitrogen/status';
import { Leaf } from 'lucide-react';

const queryClient = new QueryClient();

type Tab = 'nitrogen' | 'compare' | 'fertilizer';

const DashboardCore = () => {
  const { mutate, data, isPending, error, variables } = useFertilizerPrediction();
  const status = useNitrogenStatus().data;
  const site = status?.state === 'ready' ? status.site : '';
  const [chosen, setTab] = useState<Tab | null>(null);
  const tab = chosen ?? (status?.state === 'disabled' ? 'fertilizer' : 'nitrogen'); // без сервиса дозы сайт открывается как раньше
  const [compared, setCompared] = useState(''); // после первого открытия страница сравнения не сбрасывается
  const [field, setField] = useState<Place>(REFERENCE);
  const crop = variables?.cropType ?? null;
  const tabClass = (name: Tab) =>
    `px-4 py-2 font-medium border-b-2 ${tab === name ? 'border-emerald-600 text-slate-900 dark:text-slate-100' : 'border-transparent text-slate-600 dark:text-slate-400'}`;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-sans pb-12">
      <header className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 sm:px-8 py-4 flex items-center gap-3">
        <Leaf className="w-6 h-6 text-emerald-600" />
        <h1 className="m-0 text-xl tracking-normal font-bold text-slate-800 dark:text-slate-100">AgroTech <span className="font-light text-slate-500 dark:text-slate-400">| удобрения и доза азота</span></h1>
      </header>

      <main className="max-w-5xl mx-auto mt-8 px-4">
        <nav className="mb-6 flex gap-2 border-b border-slate-200 dark:border-slate-800">
          <button type="button" className={tabClass('nitrogen')} aria-current={tab === 'nitrogen' ? 'page' : undefined} onClick={() => setTab('nitrogen')}>Доза азота</button>
          {(site || compared) && (
            <button type="button" className={tabClass('compare')} aria-current={tab === 'compare' ? 'page' : undefined} onClick={() => { setCompared(compared || site); setTab('compare'); }}>Сравнение вариантов</button>
          )}
          <button type="button" className={tabClass('fertilizer')} aria-current={tab === 'fertilizer' ? 'page' : undefined} onClick={() => setTab('fertilizer')}>Подбор удобрения</button>
        </nav>

        <div hidden={tab !== 'nitrogen'}><NitrogenPage crop={crop} field={field} onField={setField} /></div>
        {compared && <div hidden={tab !== 'compare'}><ComparePage site={compared} field={field} /></div>}
        <div hidden={tab !== 'fertilizer'}>
        <PredictionForm onSubmit={(formData) => mutate(formData)} isLoading={isPending} />
        {error && <p role="alert" className="mt-4 text-red-700 dark:text-red-400">Подбор не удался: сервер не ответил. Попробуйте ещё раз.</p>}

        {data && (
          <div className="animate-in fade-in slide-in-from-bottom-4 duration-500 ease-out">
            <ResultView result={data} />
            <p className="mt-4 text-sm text-slate-600 dark:text-slate-400">
              Подбор удобрения – учебная модель: она обучена на расширенном наборе данных и на полевых опытах не проверена.
              В этих данных при осадках больше 280 мм почти всегда указан карбамид (Urea); вымывание азота они не учитывают.
            </p>
            {crop === 'Barley' && (
              <button type="button" className="mt-3 px-4 py-2 rounded-lg font-medium text-sm border border-slate-400 text-slate-900 dark:text-slate-100" onClick={() => setTab('nitrogen')}>Рассчитать дозу азота для ячменя</button>
            )}
          </div>
        )}
        </div>
      </main>
    </div>
  );
};

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <DashboardCore />
    </QueryClientProvider>
  );
}

export default App;