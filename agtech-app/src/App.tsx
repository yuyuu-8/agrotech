import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PredictionForm } from './components/PredictionForm';
import { ResultView } from './components/ResultView';
import { useFertilizerPrediction } from './hooks/useFertilizerPrediction';
import { NitrogenPage } from './nitrogen/NitrogenPage';
import { Leaf } from 'lucide-react';

const queryClient = new QueryClient();

const DashboardCore = () => {
  const { mutate, data, isPending, variables } = useFertilizerPrediction();
  const [tab, setTab] = useState<'fertilizer' | 'nitrogen'>('fertilizer');
  const [opened, setOpened] = useState(false); // после первого открытия раздел не сбрасывается
  const crop = variables?.cropType ?? null;
  const openNitrogen = () => {
    setOpened(true);
    setTab('nitrogen');
  };
  const tabClass = (name: typeof tab) =>
    `px-4 py-2 font-medium border-b-2 ${tab === name ? 'border-emerald-600 text-slate-900' : 'border-transparent text-slate-600'}`;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans pb-12">
      <header className="bg-white border-b border-slate-200 px-8 py-4 flex items-center gap-3">
        <Leaf className="w-6 h-6 text-emerald-600" />
        <h1 className="text-xl font-bold text-slate-800">AgVend <span className="font-light text-slate-500">| Agronomy Decision Support</span></h1>
      </header>

      <main className="max-w-5xl mx-auto mt-8 px-4">
        <nav className="mb-6 flex gap-2 border-b border-slate-200">
          <button type="button" className={tabClass('fertilizer')} aria-current={tab === 'fertilizer' ? 'page' : undefined} onClick={() => setTab('fertilizer')}>Подбор удобрения</button>
          <button type="button" className={tabClass('nitrogen')} aria-current={tab === 'nitrogen' ? 'page' : undefined} onClick={openNitrogen}>Доза азота</button>
        </nav>

        {opened && <div hidden={tab !== 'nitrogen'}><NitrogenPage key={crop} crop={crop} /></div>}
        <div hidden={tab !== 'fertilizer'}>
        <div className="mb-6 flex items-center justify-between">
          <div>
            <h2 className="text-2xl font-bold text-slate-800">Fertilizer Recommendation AI</h2>
            <p className="text-slate-500">Run ML inference based on real-time field data.</p>
          </div>
          <div className="bg-white px-4 py-2 border border-slate-200 rounded-md shadow-sm text-sm font-medium">
            Active Context: <span className="text-emerald-600">Sector 7-G (Winter Wheat)</span>
          </div>
        </div>

        <PredictionForm onSubmit={(formData) => mutate(formData)} isLoading={isPending} />

        {data && (
          <div className="animate-in fade-in slide-in-from-bottom-4 duration-500 ease-out">
            <ResultView result={data} />
            <p className="mt-4 text-sm text-slate-600">
              Подбор удобрения – учебная модель: она обучена на расширенном наборе данных и на полевых опытах не проверена.
              В этих данных при осадках больше 280 мм почти всегда указан карбамид (Urea); вымывание азота они не учитывают.
            </p>
            {crop === 'Barley' && (
              <button type="button" className="mt-3 px-4 py-2 rounded-lg font-medium text-sm border border-slate-400 text-slate-900" onClick={openNitrogen}>Рассчитать дозу азота для ячменя</button>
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