import { useMutation, useQuery } from '@tanstack/react-query';
import { type FormEvent, lazy, Suspense, useEffect, useState } from 'react';
import { api, type Place, REFERENCE } from './api';
import { MapBoundary } from './MapBoundary';
import { placeName } from './texts';
import { input, note, primary, Problem, secondary } from './ui';

const FieldMap = lazy(() => import('./FieldMap')); // библиотека карты больше остального сайта

const PROBLEMS: Record<string, string> = {
  NO_SOIL_DATA: 'В SoilGrids нет данных о почве в этой точке: обычно это город или вода.',
  SOIL_UNAVAILABLE: 'SoilGrids не отвечает, повторите позже.',
  WEATHER_UNAVAILABLE: 'NASA POWER не отвечает, повторите позже.',
};

export function FieldPicker({ field, onPick }: { field: Place; onPick: (field: Place) => void }) {
  const [own, setOwn] = useState(false);
  const [point, setPoint] = useState({ lat: '', lon: '' });
  const [mineral, setMineral] = useState(false);
  const create = useMutation({ mutationFn: api.createField });
  const id = create.data?.id;
  const { data: prepared, error } = useQuery({
    queryKey: ['nitrogen-field', id, create.submittedAt],
    queryFn: () => api.field(id!),
    enabled: id !== undefined,
    refetchInterval: ({ state }) => (state.data && state.data.status !== 'preparing' ? false : 2000),
  });
  useEffect(() => {
    if (prepared?.status === 'ready') onPick(prepared);
  }, [prepared, onPick]);
  const busy = create.isPending || (id !== undefined && (prepared === undefined || prepared.status === 'preparing'));

  const [lat, lon] = [point.lat, point.lon].map((text) => (/^\d+([.,]\d+)?$/.test(text) ? Number(text.replace(',', '.')) : NaN));
  const onMap = lat <= 90 && lon <= 180 ? { lat, lon } : null;

  function move(next: typeof point) {
    setPoint(next);
    setMineral(false); // почву подтверждали для другой точки
    create.reset();
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    create.mutate({ lat, lon, soil: 'field', mineral_soil: mineral });
  }

  return (
    <div className="space-y-3">
      <p className="text-[var(--text-h)]">Считаем для: <strong>{placeName(field)}</strong></p>
      {!own ? (
        <button type="button" className={secondary} onClick={() => setOwn(true)}>Выбрать другое поле</button>
      ) : (
        <form onSubmit={submit} className="space-y-3 max-w-2xl">
          <p>Щёлкните по своему полю на карте или введите координаты.</p>
          <MapBoundary>
            <Suspense fallback={<div className="h-80" />}>
              <FieldMap place={onMap} onPick={(la, lo) => move({ lat: String(la).replace('.', ','), lon: String(lo).replace('.', ',') })} />
            </Suspense>
          </MapBoundary>
          <div className="grid grid-cols-2 gap-3">
            <label className={note}>Широта<input value={point.lat} onChange={(e) => move({ ...point, lat: e.target.value.trim() })} inputMode="decimal" required pattern="\d+([.,]\d+)?" className={input} /></label>
            <label className={note}>Долгота<input value={point.lon} onChange={(e) => move({ ...point, lon: e.target.value.trim() })} inputMode="decimal" required pattern="\d+([.,]\d+)?" className={input} /></label>
          </div>
          <label className="flex gap-2 items-baseline text-sm text-[var(--text-h)]"><input type="checkbox" required checked={mineral} onChange={(e) => setMineral(e.target.checked)} />Это пашня на минеральной почве, не торфяник</label>
          <div className="flex gap-3">
            <button type="submit" className={primary} disabled={busy}>{busy ? 'Загружаю погоду и почву…' : 'Взять это поле'}</button>
            <button type="button" className={secondary} onClick={() => { move({ lat: '', lon: '' }); setOwn(false); onPick(REFERENCE); }}>Вернуться к опорному</button>
          </div>
          {prepared?.status === 'failed' && <Problem>{PROBLEMS[prepared.error?.split(':')[0] ?? ''] ?? 'Не удалось подготовить поле.'}</Problem>}
          {(create.error ?? error) && <Problem>{(create.error ?? error)!.message}</Problem>}
        </form>
      )}
    </div>
  );
}
